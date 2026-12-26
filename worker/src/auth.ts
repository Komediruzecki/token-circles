// Zero-dependency auth for Cloudflare Workers, adapted from the mercurypitch
// db-worker module. Built entirely on WebCrypto + a D1 handle, so the core is
// portable — it can be lifted into a shared cross-app auth library later.
//
// Differences from mercurypitch (chosen for a finance app):
//   - the JWT lives in an httpOnly, Secure, SameSite=Lax COOKIE, not localStorage
//     + Authorization header (not XSS-exfiltratable; the OAuth callback can
//     Set-Cookie then 302 to a clean URL, no #fragment hand-off).
//   - shorter token TTL (7 days).
//   - integer user ids (matches the existing schema + profiles.user_id).
//
// Strategy: stateless JWT (HS256) + Google Sign-In (server-side code flow with a
// signed-state CSRF guard). Logout / "sign out everywhere" via a token_version
// counter on the user row.

import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, Env } from './index';
import { logAuthEvent } from './authlog';
import { CLEARED_KINDS, type ClearedKind } from '../../shared/accessCleared';
import { ACCOUNT_ANSWERS } from '../../shared/accountAnswers.messages';
import { claimWelcome, claimWelcomeOnConfirm, welcomeClaimed } from './welcome';
import { defaultCategoryInserts } from './profileData';
import { sha256Hex } from './email-verification';
import { appOrigins } from './request-origin';
import { fallBackToStoredZone } from './local-date';
import { once } from './once';
import { derivedHmacKey } from './derived-key';

const encoder = new TextEncoder();

/**
 * The session cookie outside local development: host-only on the API's host, Secure, Path=/. The
 * `__Host-` prefix makes a browser refuse it unless it is exactly that, so nothing can set it with
 * a Domain or a narrower Path.
 */
export const SESSION_COOKIE = '__Host-fm_session';
/**
 * The session cookie's name without the prefix. Local development uses it, because a `__Host-`
 * cookie must be Secure and local development is plain http. Deployments used it up to 6.0.0, on
 * the parent domain (COOKIE_DOMAIN): it is still read, and every response that sets or ends a
 * session clears it (sendSession, endSession), until the last session issued under it has run out
 * (TOKEN_TTL_SECONDS).
 */
export const PLAIN_SESSION_COOKIE = 'fm_session';
/** The name this deployment gives its session cookie. */
export function sessionCookieName(env: Env): string {
  return env.APP_ENV === 'development' ? PLAIN_SESSION_COOKIE : SESSION_COOKIE;
}
/**
 * How long a session token is good for. Not refreshed: `issueSessionCookie` is called only at
 * sign-in, so `auth_sessions.created_at + TOKEN_TTL_SECONDS` is exactly when a session dies.
 */
export const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
// Cloudflare Workers' WebCrypto rejects PBKDF2 with more than 100,000 iterations
// ("iteration counts above 100000 are not supported"), so this is the runtime ceiling — a
// higher value (e.g. OWASP's 600k) makes hashPassword/verify throw at runtime. Do not raise it
// without moving to a KDF the Workers runtime supports at higher cost (e.g. Argon2id via WASM).
const PBKDF2_ITERATIONS = 100_000;

// ── base64url ────────────────────────────────────────────────────────────────
export function b64urlEncode(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// ── JWT (HS256) ──────────────────────────────────────────────────────────────
export async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

interface JwtPayload {
  sub: string; // user id (stringified integer)
  provider: string; // 'google' | 'password'
  iat: number;
  exp: number;
  v: number; // token_version, for revocation
  sid?: string; // sessions.id — absent on tokens issued before the sessions table existed
}

async function signJwt(payload: JwtPayload, secret: string): Promise<string> {
  const header = b64urlEncode(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64urlEncode(encoder.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(data));
  return `${data}.${b64urlEncode(sig)}`;
}

async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    // b64urlDecode can throw on a malformed cookie — keep it inside the try so a garbage
    // token fails closed to null (→ 401), never an unhandled 500.
    const valid = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(secret),
      b64urlDecode(sig),
      encoder.encode(`${header}.${body}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as JwtPayload;
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// ── Passwords (PBKDF2-SHA256) — for native email/password accounts ────────────
// Stored as `pbkdf2$<iterations>$<salt>$<hash>`. The iteration count lives in the string so a
// stored hash is self-describing: raising PBKDF2_ITERATIONS later needs no data migration.
async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256
  );
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(bits)}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iters, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  // Verify with the iteration count embedded in the stored hash (self-describing format), so a
  // future change to PBKDF2_ITERATIONS never invalidates existing hashes.
  const bits = new Uint8Array(await pbkdf2(password, b64urlDecode(saltB64), Number(iters)));
  const expected = b64urlDecode(hashB64);
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i]! ^ expected[i]!;
  return diff === 0;
}

// ── Session cookie ────────────────────────────────────────────────────────────
/**
 * A cookie the API sets on its own host: HttpOnly, SameSite=Lax, Path=/, and Secure outside local
 * development. No Domain, so a browser keeps it for this host alone. The app is on the parent
 * domain, which is the same site, so its credentialed requests carry it, and so does a top-level
 * navigation to the API (a confirm link, Google's redirect back).
 */
export function cookie(name: string, value: string, maxAgeSeconds: number, env: Env): string {
  const secure = env.APP_ENV !== 'development'; // local http dev can't send Secure cookies
  const attrs = [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'Secure' : '',
  ];
  return attrs.filter(Boolean).join('; ');
}

/**
 * The Set-Cookie that removes the session cookie of 6.0.0 and before: PLAIN_SESSION_COOKIE on
 * COOKIE_DOMAIN, the Domain it was set with. Null when that is the cookie this deployment sets
 * anyway (local development without a COOKIE_DOMAIN).
 */
function clearedPlainSessionCookie(env: Env): string | null {
  if (sessionCookieName(env) === PLAIN_SESSION_COOKIE && !env.COOKIE_DOMAIN) return null;
  const line = cookie(PLAIN_SESSION_COOKIE, '', 0, env);
  return env.COOKIE_DOMAIN ? `${line}; Domain=${env.COOKIE_DOMAIN}` : line;
}

/**
 * The Set-Cookie lines that put a session (`sessionLine`, from issueSession) in the browser: it,
 * and the removal of the 6.0.0 cookie, so a browser never holds two sessions at once.
 */
function sessionSetCookies(env: Env, sessionLine: string): string[] {
  const plain = clearedPlainSessionCookie(env);
  return plain ? [sessionLine, plain] : [sessionLine];
}

/** The Set-Cookie lines that end the browser's session: under both names. */
function endedSessionSetCookies(env: Env): string[] {
  return sessionSetCookies(env, cookie(sessionCookieName(env), '', 0, env));
}

/** Where a route puts its Set-Cookie lines: its context, or the headers of a Response it built. */
export type SetCookieTarget =
  Headers | { header(name: 'Set-Cookie', value: string, options: { append: true }): void };

/**
 * Append `lines` to `to` as Set-Cookie headers, one each. Appended, never set: a route that sets
 * one header would replace the line before it.
 */
function appendSetCookies(to: SetCookieTarget, lines: readonly string[]): void {
  for (const line of lines) {
    if (to instanceof Headers) to.append('Set-Cookie', line);
    else to.header('Set-Cookie', line, { append: true });
  }
}

/** Put a session (`sessionLine`, from issueSession) on a route's answer. */
export function sendSession(to: SetCookieTarget, env: Env, sessionLine: string): void {
  appendSetCookies(to, sessionSetCookies(env, sessionLine));
}

/** End the browser's session on a route's answer. */
export function endSession(to: SetCookieTarget, env: Env): void {
  appendSetCookies(to, endedSessionSetCookies(env));
}

/**
 * EVERY value the request carries for this cookie name, in the order the browser sent them.
 *
 * Usually one. But cookie identity is (name, Domain, Path), not name alone, so one request can
 * legitimately carry several `fm_session` values — and did: up to 6.0.0 prod issued its cookie on
 * `.tokencircles.com`, which domain-matches `api.dev.tokencircles.com`, so a browser that had
 * signed into both sent prod's cookie AND dev's to the dev API.
 *
 * The old version returned the FIRST match and stopped. RFC 6265 §5.4 sorts equal-Path cookies
 * oldest-first, so the first match is the STALEST one — which made this deterministic rather than
 * flaky: the dev API kept verifying prod's JWT, failed the token_version check against its own
 * database, and answered 401 to a user who had just logged in successfully. Signing in again
 * could not fix it, because the fresh cookie was appended behind the stale one. Only clearing
 * site data cleared it.
 */
export function readCookies(request: Request, name: string): string[] {
  const header = request.headers.get('Cookie');
  if (!header) return [];
  const values: string[] = [];
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) values.push(v.join('='));
  }
  return values;
}

/** What the device was, recorded once at sign-in so it can be shown back to the user later. */
export interface SessionOrigin {
  userAgent?: string | null;
  ip?: string | null;
}

// ── Writes bound to what a request checked ───────────────────────────────────────
//
// A new session or credential is written only while the account's token_version is still the
// one the request checked: confirming an address (which clears what was set up before it) and
// signing out everywhere both move it on. The condition rides in the same statement as the
// write, so nothing can land between the two, and a write it stops answers TRY_AGAIN.

/** The account a request checked, and its token_version as the check read it. */
export interface Bound {
  userId: number;
  tokenVersion: number;
}

/** Holds while users.token_version is still the one checked. Binds the user id, then the version. */
export const SAME_TOKEN_VERSION = 'EXISTS (SELECT 1 FROM users WHERE id = ? AND token_version = ?)';

/** What a route answers, with 409, when a write it allowed found the account had moved on. */
export const TRY_AGAIN = 'Please try again.';

/** The signed-in account of a request that passed requireAuth, for a bound write. */
export function boundTo(c: Context<AppEnv>): Bound {
  const tokenVersion = c.get('tokenVersion');
  if (tokenVersion === undefined)
    throw new Error('boundTo needs a request that passed requireAuth');
  return { userId: c.get('userId'), tokenVersion };
}

/** A sign-in that checked out: who, how, and the token_version the check read. */
export interface SignIn extends Bound {
  provider: string;
}

/**
 * Record a session for a sign-in that checked out, and return its Set-Cookie value. Null when the
 * account's token_version is no longer the one the sign-in read: then nothing was written.
 *
 * The `auth_sessions` row's id goes in the token, which is what makes one device revocable
 * without touching the others. A sign-in is a proof of who it is, so the row starts with one
 * (`proved_at`, reauth.ts).
 */
export async function issueSessionCookie(
  env: Env,
  signIn: SignIn,
  origin: SessionOrigin = {}
): Promise<string | null> {
  return (await issueSession(env, signIn, origin))?.cookie ?? null;
}

/** A session's end key (migration 0062): 32 random bytes, as 64 hex digits. */
export function newSessionEndKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * issueSessionCookie, with the session's id and its end key. A sign-in that answers JSON names
 * both (`session_id`, `end_key`): the app compares sessions by the id, and can end exactly this one
 * later with POST /api/auth/end-session and the key, without the cookie, which by then may be a
 * newer session's. The key is answered only to its own session and never listed (migration 0062).
 */
export async function issueSession(
  env: Env,
  signIn: SignIn,
  origin: SessionOrigin = {}
): Promise<{ cookie: string; sessionId: string; endKey: string } | null> {
  if (!env.JWT_SECRET) throw new Error('JWT_SECRET not configured');
  const sid = crypto.randomUUID();
  const endKey = newSessionEndKey();
  const written = await env.DB.prepare(
    `INSERT INTO auth_sessions (id, user_id, provider, user_agent, ip, end_key, proved_at)
     SELECT ?, ?, ?, ?, ?, ?, datetime('now') WHERE ${SAME_TOKEN_VERSION}`
  )
    .bind(
      sid,
      signIn.userId,
      signIn.provider,
      origin.userAgent ?? null,
      origin.ip ?? null,
      endKey,
      signIn.userId,
      signIn.tokenVersion
    )
    .run();
  if ((written.meta.changes ?? 0) === 0) return null;
  const now = Math.floor(Date.now() / 1000);
  const token = await signJwt(
    {
      sub: String(signIn.userId),
      provider: signIn.provider,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
      v: signIn.tokenVersion,
      sid,
    },
    env.JWT_SECRET
  );
  return {
    cookie: cookie(sessionCookieName(env), token, TOKEN_TTL_SECONDS, env),
    sessionId: sid,
    endKey,
  };
}

export interface AuthUser {
  userId: number;
  provider: string;
  /** Which device this is. Absent for a token issued before the sessions table existed. */
  sessionId?: string;
  /** users.token_version as this request's check read it, for writes bound to it. */
  tokenVersion: number;
  /** The account waits for its confirm link (emailUnconfirmed), as this request's check read it. */
  unconfirmed: boolean;
  /** users.time_zone as this request's check read it: the calendar of a request that sent none. */
  timeZone?: string | null;
}

/**
 * Whether an account waits for its confirm link before it can use the app: a password account
 * whose address is not confirmed. Google confirms the address it hands over, and an account that
 * Google signed into is never asked. The row decides, so an account made before this rule is
 * asked too.
 */
export function emailUnconfirmed(row: {
  auth_provider: string | null;
  email_verified: number | null;
}): boolean {
  return row.auth_provider === 'password' && !row.email_verified;
}

/**
 * The opposite of emailUnconfirmed in SQL, for the work that runs with no request in front of it:
 * the account in `users` (the name the query gives the users table) does not wait for its confirm
 * link. A query that LEFT JOINs users and finds no account counts it as not waiting.
 */
export function notWaitingForConfirmLinkSql(users: string): string {
  return `(${users}.auth_provider IS NOT 'password' OR ${users}.email_verified <> 0)`;
}

/**
 * What a session or API token of an account waiting for its confirm link is answered, with 403,
 * on a route that needs a confirmed address. `code` is what the app reads; `error` is for anyone
 * else.
 */
export const EMAIL_UNCONFIRMED = {
  get error() {
    return ACCOUNT_ANSWERS.confirmEmail;
  },
  code: 'EMAIL_UNCONFIRMED',
} as const;

/**
 * How stale `last_seen_at` is allowed to get. Writing it on every request would put a D1 write in
 * front of every authenticated call for a column nobody reads more precisely than "today".
 */
const SESSION_TOUCH_SECONDS = 300;

/** Why a session was refused. Logged, never returned to the caller — see authlog.ts. */
export type AuthFailure =
  | 'not_configured'
  | 'no_cookie'
  | 'bad_token'
  | 'unknown_user'
  /** token_version moved past this token — "sign out everywhere". */
  | 'revoked'
  /** The token is fine; the device it belongs to was signed out. */
  | 'session_ended';

/** The session cookie a request signed in with, for /api/auth/me to move it to its new name. */
export interface HeldSession {
  /** The cookie's name: SESSION_COOKIE or PLAIN_SESSION_COOKIE. */
  name: string;
  token: string;
  /** When the token runs out, in seconds since the epoch. */
  exp: number;
  /** Whether the request carried any PLAIN_SESSION_COOKIE, good or not. */
  plainCarried: boolean;
}

export interface AuthResult {
  user: AuthUser | null;
  reason?: AuthFailure;
  /** The cookie that signed in, when one did. */
  held?: HeldSession;
  /**
   * How many session cookies the request carried. More than one means duplicates across Domain or
   * Path scopes — worth surfacing, because it is invisible from the outside and it is what turns
   * a working login into a permanent 401.
   */
  cookieCount: number;
}

/**
 * Portable core: verify the session cookie against the JWT secret + D1. No Hono dependency.
 *
 * Tries every session cookie on the request rather than only the first. One that fails is not
 * evidence the request is unauthenticated — it may simply be another deployment's cookie riding
 * along on a shared parent domain — so the first one that actually verifies wins, whatever order
 * the browser chose to send them in. Both names are read, SESSION_COOKIE's values first, so a
 * browser that holds a session under each signs in with the newer name's.
 */
export async function authenticateRequest(request: Request, env: Env): Promise<AuthResult> {
  if (!env.JWT_SECRET) return { user: null, reason: 'not_configured', cookieCount: 0 };
  const prefixed = readCookies(request, SESSION_COOKIE).map((token) => ({
    name: SESSION_COOKIE,
    token,
  }));
  const plain = readCookies(request, PLAIN_SESSION_COOKIE).map((token) => ({
    name: PLAIN_SESSION_COOKIE,
    token,
  }));
  const tokens = [...prefixed, ...plain];
  if (tokens.length === 0) return { user: null, reason: 'no_cookie', cookieCount: 0 };

  // Keep the most informative failure to report. A token that verified and was then revoked says
  // far more than one that was never ours to begin with.
  let reason: AuthFailure = 'bad_token';
  for (const { name, token } of tokens) {
    const payload = await verifyJwt(token, env.JWT_SECRET);
    if (!payload) continue;
    // Fail closed: the user must still exist, and a token whose version is below the
    // stored token_version was revoked (logout / "sign out everywhere"). Whether the account
    // waits for its confirm link is read in the same statement (requireAuth).
    const user = await env.DB.prepare(
      'SELECT token_version, email_verified, auth_provider, time_zone FROM users WHERE id = ?'
    )
      .bind(Number(payload.sub))
      .first<{
        token_version: number;
        email_verified: number;
        auth_provider: string;
        time_zone: string | null;
      }>();
    if (!user) {
      if (reason === 'bad_token') reason = 'unknown_user';
      continue;
    }
    if (user.token_version > (payload.v ?? 0)) {
      reason = 'revoked';
      continue;
    }
    if (payload.sid !== undefined) {
      const session = await env.DB.prepare(
        'SELECT id, last_seen_at FROM auth_sessions WHERE id = ? AND user_id = ?'
      )
        .bind(payload.sid, Number(payload.sub))
        .first<{ id: string; last_seen_at: string }>();
      // The row is gone: this device was signed out, here or from the session list.
      if (!session) {
        reason = 'session_ended';
        continue;
      }
      // Conditional, so an idle-ish session costs one write every SESSION_TOUCH_SECONDS rather
      // than one per request. Fire-and-forget: a failed touch must never fail the request.
      void env.DB.prepare(
        `UPDATE auth_sessions SET last_seen_at = datetime('now')
         WHERE id = ? AND last_seen_at <= datetime('now', ?)`
      )
        .bind(payload.sid, `-${SESSION_TOUCH_SECONDS} seconds`)
        .run()
        .catch(() => undefined);
    }
    return {
      user: {
        userId: Number(payload.sub),
        provider: payload.provider,
        ...(payload.sid !== undefined ? { sessionId: payload.sid } : {}),
        tokenVersion: user.token_version,
        unconfirmed: emailUnconfirmed(user),
        timeZone: user.time_zone,
      },
      held: { name, token, exp: payload.exp, plainCarried: plain.length > 0 },
      cookieCount: tokens.length,
    };
  }
  return { user: null, reason, cookieCount: tokens.length };
}

/**
 * Delete `auth_sessions` rows whose token has expired.
 *
 * The row is what "signed in on this device" means, and nothing else removes one except an
 * explicit sign-out. So without this the table grew by a row per sign-in forever, and — worse —
 * `GET /api/auth/sessions` listed every one of them: a browser signed into once a month showed up
 * a dozen times, each entry indistinguishable from the live session, and "sign out this device"
 * on any of them revoked nothing because there was nothing left to revoke.
 *
 * A day of slack past the TTL, so a row is never removed while its token still verifies. Being
 * swept early would sign someone out a moment before their token was due to expire, for no reason
 * beyond the two clocks disagreeing.
 */
export async function sweepExpiredSessions(env: Env): Promise<void> {
  await env.DB.prepare(`DELETE FROM auth_sessions WHERE created_at <= datetime('now', ?)`)
    .bind(`-${TOKEN_TTL_SECONDS + 24 * 60 * 60} seconds`)
    .run();
}

export async function getAuthFromRequest(request: Request, env: Env): Promise<AuthUser | null> {
  return (await authenticateRequest(request, env)).user;
}

/**
 * The session check, for a route an account waiting for its confirm link may reach
 * (`unconfirmedToo`) or may not.
 */
function sessionCheck(unconfirmedToo: boolean): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = await authenticateRequest(c.req.raw, c.env);
    if (!auth.user) {
      // A 401 is the one 4xx that can mean the SERVER is wrong, so unlike the other 4xx it is
      // recorded — with the reason, and with how many session cookies came in.
      logAuthEvent(c, {
        event: 'session',
        outcome: 'denied',
        reason: auth.reason,
        cookieCount: auth.cookieCount,
      });
      return c.json({ error: 'Unauthorized' }, 401);
    }
    if (auth.user.unconfirmed && !unconfirmedToo) return c.json(EMAIL_UNCONFIRMED, 403);
    c.set('userId', auth.user.userId);
    c.set('tokenVersion', auth.user.tokenVersion);
    if (auth.user.sessionId !== undefined) c.set('sessionId', auth.user.sessionId);
    if (auth.held) c.set('heldSession', auth.held);
    fallBackToStoredZone(c, auth.user.timeZone);
    // A create that carries a key counts once, however often it is sent (once.ts).
    return once(c, next);
  };
}

/**
 * Hono middleware: 401 unless authenticated; exposes the user id via c.get('userId'). A session of
 * an account waiting for its confirm link (emailUnconfirmed) is answered 403 EMAIL_UNCONFIRMED.
 */
export const requireAuth: MiddlewareHandler<AppEnv> = sessionCheck(false);

/**
 * requireAuth that also lets in an account waiting for its confirm link, for the few routes it
 * needs to confirm its address or leave: who is signed in, signing out, sending the link again,
 * and finishing a link opened before signing in. Every other route uses requireAuth.
 */
export const requireAuthEvenUnconfirmed: MiddlewareHandler<AppEnv> = sessionCheck(true);

/**
 * Move a session held under PLAIN_SESSION_COOKIE to SESSION_COOKIE, for the request the app makes
 * at every start (GET /api/auth/me). Nobody signs in again for the new name:
 *
 * - Signed in with the plain cookie: the same token goes under the new name, for what is left of
 *   its life. Never a new token, and never a longer one. The plain cookie stays for now.
 * - Signed in with the new name while the plain one rides along: the plain one is cleared. So it
 *   goes only once the browser has sent the new one back.
 *
 * Nothing to do in local development, whose session cookie keeps the plain name.
 */
export function moveSessionCookie(c: Context<AppEnv>): void {
  const held = c.get('heldSession');
  const name = sessionCookieName(c.env);
  if (!held || name === PLAIN_SESSION_COOKIE) return;
  if (held.name !== name) {
    const left = held.exp - Math.floor(Date.now() / 1000);
    if (left > 0) appendSetCookies(c, [cookie(name, held.token, left, c.env)]);
    return;
  }
  if (!held.plainCarried) return;
  const plain = clearedPlainSessionCookie(c.env);
  if (plain) appendSetCookies(c, [plain]);
}

// ── Google Sign-In ────────────────────────────────────────────────────────────
export interface GoogleClaims {
  aud: string;
  sub: string;
  iss?: string;
  exp?: string;
  email?: string;
  email_verified?: string;
  name?: string;
  picture?: string;
}

/** Verify a Google id_token via the v3 tokeninfo endpoint and check the audience. */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string
): Promise<GoogleClaims | null> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/tokeninfo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken }),
  });
  if (!res.ok) return null;
  const claims = (await res.json()) as GoogleClaims;
  if (claims.aud !== clientId) return null; // critical: this token was minted for us
  // Defense in depth — tokeninfo already validates the token, but pin the issuer and expiry too.
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com')
    return null;
  if (claims.exp && Number(claims.exp) < Math.floor(Date.now() / 1000)) return null;
  return claims;
}

// Signed, stateless OAuth `state` (CSRF + open-redirect guard). No server storage.
interface OAuthState {
  returnTo: string;
  ts: number;
  /** SHA-256 (hex) of the nonce in the GOOGLE_STATE_COOKIE the start route left in the browser. */
  browser: string;
}
/** The HKDF label of the state's key (derived-key.ts): one deployment's state is refused on another. */
const STATE_KEY_LABEL = 'token-circles oauth-state v1';
const stateKey = (secret: string, appEnv: string | undefined) =>
  derivedHmacKey(secret, STATE_KEY_LABEL, appEnv);

export async function signState(
  state: OAuthState,
  secret: string,
  appEnv: string | undefined
): Promise<string> {
  const body = b64urlEncode(encoder.encode(JSON.stringify(state)));
  const sig = await crypto.subtle.sign(
    'HMAC',
    await stateKey(secret, appEnv),
    encoder.encode(body)
  );
  return `${body}.${b64urlEncode(sig)}`;
}
export async function verifyState(
  raw: string,
  secret: string,
  appEnv: string | undefined
): Promise<OAuthState | null> {
  const [body, sig] = raw.split('.');
  if (!body || !sig) return null;
  // A signature that is not base64url is a state this Worker never signed: refused, not thrown.
  let mac: Uint8Array;
  try {
    mac = b64urlDecode(sig);
  } catch {
    return null;
  }
  const valid = await crypto.subtle.verify(
    'HMAC',
    await stateKey(secret, appEnv),
    mac,
    encoder.encode(body)
  );
  if (!valid) return null;
  try {
    const state = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as OAuthState;
    if (
      typeof state.returnTo !== 'string' ||
      typeof state.ts !== 'number' ||
      typeof state.browser !== 'string'
    )
      return null;
    if (Date.now() - state.ts > STATE_TTL_MS) return null;
    return state;
  } catch {
    return null;
  }
}

// ── The browser a Google sign-in started in ───────────────────────────────────
//
// The start route leaves a random nonce in this cookie and signs its hash into the `state`. Google
// hands the state back, and the callback finishes the sign-in only when the request carries the
// nonce that hashes to it, so a sign-in finishes in the browser that started it. Host-only and
// limited to the callback's Path; SameSite=Lax still sends it on Google's top-level redirect.
export const GOOGLE_STATE_COOKIE = 'fm_google_state';
export const GOOGLE_CALLBACK_PATH = '/api/auth/google/callback';
/** The cookie lives no longer than the state it belongs to. */
export const GOOGLE_STATE_COOKIE_TTL_SECONDS = STATE_TTL_MS / 1000;

export function googleStateCookie(value: string, maxAgeSeconds: number, env: Env): string {
  const secure = env.APP_ENV !== 'development'; // local http dev can't send Secure cookies
  return [
    `${GOOGLE_STATE_COOKIE}=${value}`,
    `Path=${GOOGLE_CALLBACK_PATH}`,
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}
export function clearedGoogleStateCookie(env: Env): string {
  return googleStateCookie('', 0, env);
}

/** A fresh nonce for the cookie, and the hash of it that goes in the state. */
export async function newGoogleBrowserNonce(): Promise<{ nonce: string; hash: string }> {
  const nonce = b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
  return { nonce, hash: await sha256Hex(nonce) };
}

/** No early exit, so the time taken says nothing about where two values differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * True when `request` carries exactly one nonce, and it is the one whose hash `state` was signed
 * with. A browser holds one: a start replaces the cookie, so two values get the same answer as a
 * nonce of another start.
 */
export async function startedInThisBrowser(request: Request, state: OAuthState): Promise<boolean> {
  const nonces = readCookies(request, GOOGLE_STATE_COOKIE).filter(Boolean);
  if (nonces.length !== 1) return false;
  return sameText(await sha256Hex(nonces[0]!), state.browser);
}

/**
 * Whether `returnTo` may be where a sign-in lands: its origin is the environment's app
 * (CORS_ORIGIN or one of APP_ORIGINS, read by appOrigins, the list the captcha's hosts come from
 * too), or, in development only, the local app on port 3800, like
 * the other allowances local dev gets (no Secure on cookies, the captcha gate off).
 */
export function isAllowedReturnTo(returnTo: string, env: Env): boolean {
  let origin: string;
  try {
    origin = new URL(returnTo).origin;
  } catch {
    return false;
  }
  const allowed = [
    ...(env.APP_ENV === 'development' ? ['http://localhost:3800', 'http://127.0.0.1:3800'] : []),
    ...appOrigins(env),
  ];
  return allowed.includes(origin);
}

/**
 * Every way into an account that can be set up before its address is confirmed, under the name
 * clearedAccess reports it by: each session (token_version also reaches tokens older than
 * auth_sessions), the password, passkeys, TOTP and its recovery codes, API tokens (the MCP
 * server's credentials too), and the unused reset links, sign-in codes and email links.
 */
const UNCONFIRMED_ACCESS = [
  ['tokenVersion', 'UPDATE users SET token_version = token_version + 1 WHERE id = ?'],
  ['password', 'UPDATE users SET password_hash = NULL WHERE id = ? AND password_hash IS NOT NULL'],
  ['sessions', 'DELETE FROM auth_sessions WHERE user_id = ?'],
  ['passkeys', 'DELETE FROM webauthn_credentials WHERE user_id = ?'],
  ['twoFactor', 'DELETE FROM totp_credentials WHERE user_id = ?'],
  ['recoveryCodes', 'DELETE FROM recovery_codes WHERE user_id = ?'],
  ['apiTokens', 'DELETE FROM api_tokens WHERE user_id = ?'],
  ['resetLinks', 'DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL'],
  ['signInCodes', 'DELETE FROM login_codes WHERE user_id = ? AND used_at IS NULL'],
  ['emailLinks', 'DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL'],
] as const;

/** How many rows of each kind the clearing removed. */
export type ClearedAccess = Record<(typeof UNCONFIRMED_ACCESS)[number][0], number>;

/**
 * The statements that clear UNCONFIRMED_ACCESS from an account.
 *
 * Each statement checks that the address is still unconfirmed when it runs, so the batch it goes
 * into acts on what that batch sees, not on a read made before it. A route that has just seen
 * proof that someone reads the address (Google sign-in, an emailed sign-in code, a reset link)
 * puts these at the front of the batch that confirms it: the confirming write has to come last,
 * and clearedAccess reads the results by position. On a confirmed account every statement here
 * does nothing.
 */
export function clearUnconfirmedAccess(db: D1Database, userId: number): D1PreparedStatement[] {
  return UNCONFIRMED_ACCESS.map(([, sql]) =>
    db
      .prepare(`${sql} AND EXISTS (SELECT 1 FROM users WHERE id = ? AND email_verified = 0)`)
      .bind(userId, userId)
  );
}

/** What the clearing removed, from the results of a batch that starts with its statements. */
export function clearedAccess(results: D1Result[]): ClearedAccess {
  return Object.fromEntries(
    UNCONFIRMED_ACCESS.map(([kind], i) => [kind, results[i]?.meta.changes ?? 0])
  ) as ClearedAccess;
}

/**
 * What the clearing removed that the person set up and would miss, by kind, which the app names
 * in its notice; empty when nothing was. A reset sets the password, so it never names one.
 * Sessions are not named: one on an account waiting for its link reaches only the Confirm your
 * email screen, and a reset signs every device out on any account.
 */
export function clearedWorthSaying(cleared: ClearedAccess, by: 'sign-in' | 'reset'): ClearedKind[] {
  const removed: Record<ClearedKind, number> = {
    password: by === 'sign-in' ? cleared.password : 0,
    passkeys: cleared.passkeys,
    'two-factor': cleared.twoFactor + cleared.recoveryCodes,
    'api-tokens': cleared.apiTokens,
  };
  return CLEARED_KINDS.filter((kind) => removed[kind] > 0);
}

/**
 * Find-or-create the user for a verified Google account. `created` is true only
 * for a brand-new account; linking Google to an existing account is not a new signup.
 * `cleared` names what linking removed that the person would miss (clearedWorthSaying), so the
 * app can say what.
 *
 * Linking to an account whose address was never confirmed first clears what was set up on it
 * before the address was confirmed (clearUnconfirmedAccess). Its data stays. A confirmed account
 * is linked and nothing else changes.
 *
 * `welcome` is true when this sign-in claimed the account's Welcome mail (welcome.ts), for the
 * caller to send: a new account with an address Google confirmed, or a link that confirms an
 * address for the first time.
 */
export async function resolveGoogleUser(
  db: D1Database,
  claims: GoogleClaims
): Promise<{
  userId: number;
  created: boolean;
  email: string | null;
  cleared: ClearedKind[];
  /** users.token_version as of the look-up, or as the join's own batch left it. */
  tokenVersion: number;
  welcome: boolean;
}> {
  const byProvider = await db
    .prepare(
      "SELECT id, token_version FROM users WHERE auth_provider = 'google' AND provider_id = ?"
    )
    .bind(claims.sub)
    .first<{ id: number; token_version: number }>();
  if (byProvider) {
    return {
      userId: byProvider.id,
      created: false,
      email: null,
      cleared: [],
      tokenVersion: byProvider.token_version,
      welcome: false,
    };
  }

  // Addresses are kept in lower case, as registration keeps them, and the match ignores case, so
  // a row kept with capitals is found too.
  const email = claims.email?.trim().toLowerCase() || null;

  // Link to an existing account with the same verified email.
  if (email && claims.email_verified === 'true') {
    const byEmail = await db
      .prepare('SELECT id FROM users WHERE lower(email) = ? ORDER BY id LIMIT 1')
      .bind(email)
      .first<{ id: number }>();
    if (byEmail) {
      // One batch, so a failure anywhere leaves the account as it was. The clearing touches the
      // account only if its address is still unconfirmed as the batch runs; a confirmed account
      // is just linked.
      const clearing = clearUnconfirmedAccess(db, byEmail.id);
      const results = await db.batch([
        ...clearing,
        // Before the write that confirms the address, after which it claims nothing.
        claimWelcomeOnConfirm(db, byEmail.id),
        db
          .prepare(
            "UPDATE users SET auth_provider = 'google', provider_id = ?, email_verified = 1 WHERE id = ?"
          )
          .bind(claims.sub, byEmail.id),
        // The version this batch leaves, which the session it leads to is bound to.
        db.prepare('SELECT token_version FROM users WHERE id = ?').bind(byEmail.id),
      ]);
      const cleared = clearedWorthSaying(clearedAccess(results), 'sign-in');
      const tokenVersion = (results.at(-1)?.results[0] as { token_version: number }).token_version;
      const welcome = welcomeClaimed(results[clearing.length]);
      return { userId: byEmail.id, created: false, email: null, cleared, tokenVersion, welcome };
    }
  }

  // New Google user. Store the email only if verified (avoids a UNIQUE(email) collision
  // with an existing account); username stays NULL for OAuth accounts.
  const verified = claims.email_verified === 'true';
  const created = await db
    .prepare(
      `INSERT INTO users (username, email, email_verified, auth_provider, provider_id)
       VALUES (NULL, ?, ?, 'google', ?) RETURNING id, token_version`
    )
    .bind(verified ? email : null, verified ? 1 : 0, claims.sub)
    .first<{ id: number; token_version: number }>();
  const userId = created!.id;
  // Every user needs a default profile (the Express backend seeded one at bootstrap);
  // without it every profile-scoped route would 403 immediately after sign-up. It starts with the
  // default categories, written with it (profileData.ts).
  await db.batch([
    db
      .prepare('INSERT INTO profiles (name, user_id) VALUES (?, ?)')
      .bind('Personal Profile', userId),
    ...defaultCategoryInserts(
      db,
      'SELECT own.id FROM profiles own WHERE own.user_id = ? AND own.name = ?',
      userId,
      'Personal Profile'
    ),
  ]);
  // Google has confirmed the address, so its welcome goes now. An account made without a
  // confirmed address has nowhere to send one.
  const welcome =
    verified && email !== null && welcomeClaimed(await claimWelcome(db, userId).run());
  return {
    userId,
    created: true,
    email: verified ? email : null,
    cleared: [],
    tokenVersion: created!.token_version,
    welcome,
  };
}
