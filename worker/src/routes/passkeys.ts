/**
 * Passkeys (WebAuthn): register in Settings, sign in with one tap.
 *
 * Ceremony state rides in a short-lived signed httpOnly cookie (fm_webauthn) exactly like the
 * 2FA challenge: the server stays stateless between "here are your options" and "verify this".
 * A user-verified passkey (device PIN / biometric) is possession + inherence in one gesture, so
 * passkey login deliberately does NOT trigger the TOTP challenge — it already is MFA. That is
 * why user verification is REQUIRED on login, not preferred.
 *
 * RP identity: the frontend origin (CORS_ORIGIN), not the API host — passkeys are minted for
 * the domain the user sees. They do not transfer across preview domains.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { AppEnv, Env } from '../index';
import {
  b64urlDecode,
  b64urlEncode,
  cookie,
  boundTo,
  issueSession,
  readCookies,
  sendSession,
  requireAuth,
  SAME_TOKEN_VERSION,
} from '../auth';
import { logAuthEvent } from '../authlog';
import { derivedHmacKey } from '../derived-key';
import { clientIp, enforce } from '../ratelimit';
import { requireProof } from '../reauth';
import { ACCOUNT_ANSWERS } from '../../../shared/accountAnswers.messages';
import { NOT_FOUND } from '../../../shared/notFound.messages';

const RP_NAME = 'Token Circles';
export const WEBAUTHN_COOKIE = 'fm_webauthn';
const CHALLENGE_TTL_SECONDS = 300;

/**
 * The user-facing origin the passkey is bound to — never the API host. No configured origin
 * means no passkeys: falling back to the request URL would mint credentials bound to
 * api.<domain>, which every login from the app origin would then fail against, silently.
 */
export function rpConfig(env: Env): { origin: string; id: string } | null {
  const origin = env.CORS_ORIGIN || env.APP_ORIGINS?.split(',')[0];
  if (!origin) return null;
  try {
    return { origin, id: new URL(origin).hostname };
  } catch {
    return null;
  }
}

// ── Signed ceremony-state cookie (same construction as the 2FA challenge, its own key) ────
interface CeremonyState {
  challenge: string;
  purpose: 'reg' | 'auth';
  /** Bound for registration: only the session that asked may answer. */
  userId?: number;
  exp: number;
}

/**
 * The HKDF label of the ceremony's key (derived-key.ts): a ceremony verifies as nothing else, and
 * one from another deployment covers nothing here.
 */
const CEREMONY_KEY_LABEL = 'token-circles passkey-ceremony v1';

async function ceremonyMac(payload: string, secret: string, appEnv: string | undefined) {
  const key = await derivedHmacKey(secret, CEREMONY_KEY_LABEL, appEnv);
  return b64urlEncode(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
}

/** Exported for the tests that sign a ceremony with another key (signed-state-keys.test.ts). */
export async function issueCeremonyCookie(
  state: Omit<CeremonyState, 'exp'>,
  env: Env
): Promise<string> {
  if (!env.JWT_SECRET) throw new Error('Auth not configured');
  const full: CeremonyState = {
    ...state,
    exp: Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SECONDS,
  };
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify(full)));
  const token = `${payload}.${await ceremonyMac(payload, env.JWT_SECRET, env.APP_ENV)}`;
  return cookie(WEBAUTHN_COOKIE, token, CHALLENGE_TTL_SECONDS, env);
}

export async function readCeremony(
  request: Request,
  env: Env,
  purpose: 'reg' | 'auth'
): Promise<CeremonyState | null> {
  if (!env.JWT_SECRET) return null;
  for (const raw of readCookies(request, WEBAUTHN_COOKIE)) {
    const [payload, mac] = raw.split('.');
    if (!payload || !mac) continue;
    const expected = await ceremonyMac(payload, env.JWT_SECRET, env.APP_ENV);
    if (mac.length !== expected.length) continue;
    let diff = 0;
    for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff !== 0) continue;
    try {
      const state = JSON.parse(new TextDecoder().decode(b64urlDecode(payload))) as CeremonyState;
      if (state.purpose !== purpose) continue;
      if (!state.exp || state.exp < Math.floor(Date.now() / 1000)) continue;
      return state;
    } catch {
      continue;
    }
  }
  return null;
}

/** What checking a passkey's answer needs of its stored credential. */
export interface CredentialRow {
  id: string;
  public_key: string;
  counter: number;
  transports: string | null;
}

/** How a stored credential's authenticator can be reached, for the browser. */
export const transportsOf = (row: Pick<CredentialRow, 'transports'>) =>
  row.transports ? (JSON.parse(row.transports) as never) : undefined;

/** A passkey's answer that holds, with its new signature counter, or why it does not. */
type Checked =
  | { ok: true; counter: number }
  | { ok: false; why: 'passkey_failed' | 'passkey_counter_regression' };

/**
 * Check a passkey's answer against its stored credential, for signing in and for proving who you
 * are (routes/reauth.ts). `challenge` is the one it had to sign, or tells whether it is. Nothing is
 * written: the caller keeps the use (keepUse) once the rest of its own checks pass.
 */
export async function checkAssertion(
  rp: { origin: string; id: string },
  row: CredentialRow,
  response: AuthenticationResponseJSON,
  challenge: string | ((signed: string) => Promise<boolean>)
): Promise<Checked> {
  try {
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      credential: {
        id: row.id,
        publicKey: new Uint8Array(b64urlDecode(row.public_key)),
        counter: row.counter,
        transports: transportsOf(row),
      },
      requireUserVerification: true,
    });
    if (!verification.verified) return { ok: false, why: 'passkey_failed' };
    return { ok: true, counter: verification.authenticationInfo.newCounter };
  } catch (err) {
    // A signature counter that runs backwards is the one signal that a credential may have
    // been CLONED — it must be distinguishable in auth_logs from an ordinary bad signature.
    const regressed = String(err).toLowerCase().includes('counter');
    return { ok: false, why: regressed ? 'passkey_counter_regression' : 'passkey_failed' };
  }
}

/** Keep that a passkey was used now, and its new signature counter. */
export async function keepUse(env: Env, id: string, counter: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE webauthn_credentials SET counter = ?, last_used_at = datetime('now') WHERE id = ?"
  )
    .bind(counter, id)
    .run();
}

/**
 * The limits on asking for a challenge and on answering one, each per network address and shared
 * by signing in and proving who you are. The first is roomier: conditional UI fires one options
 * call per login-screen load, so an office behind one IP burns these without anyone clicking
 * anything.
 */
export const passkeyOptionsLimit = (c: Context<AppEnv>) =>
  enforce(c, `passkey-options-ip:${clientIp(c)}`, 60, 900);
export const passkeyVerifyLimit = (c: Context<AppEnv>) =>
  enforce(c, `passkey-verify-ip:${clientIp(c)}`, 30, 900);

export const passkeyRoutes = new Hono<AppEnv>();

const MAX_PASSKEYS_PER_USER = 10;

// Adding a passkey, and removing one, need a fresh proof (reauth.ts): a passkey signs in on its own.
passkeyRoutes.post('/api/auth/passkeys/register/options', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  const rp = rpConfig(c.env);
  if (!rp) return c.json({ error: 'Auth not configured' }, 500);
  const rl = await enforce(c, `passkey-reg:${userId}`, 20, 3600);
  if (rl) return rl;
  const user = await c.env.DB.prepare('SELECT email, username FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email: string | null; username: string | null }>();
  const existing = await c.env.DB.prepare(
    'SELECT id, transports FROM webauthn_credentials WHERE user_id = ?'
  )
    .bind(userId)
    .all<{ id: string; transports: string | null }>();
  if (existing.results.length >= MAX_PASSKEYS_PER_USER) {
    // Unbounded rows would eventually overflow authenticators' excludeCredentials limits and
    // break the legitimate owner's own "add" button.
    return c.json({ error: ACCOUNT_ANSWERS.passkeyLimit }, 400);
  }
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.id,
    // The copy pins the generic to Uint8Array<ArrayBuffer>, which simplewebauthn requires.
    userID: new Uint8Array(new TextEncoder().encode(String(userId))),
    userName: user?.email || user?.username || `user-${userId}`,
    attestationType: 'none',
    excludeCredentials: existing.results.map((row) => ({
      id: row.id,
      transports: transportsOf(row),
    })),
    authenticatorSelection: {
      // Discoverable, so the login button works with no username typed first. UV required to
      // MATCH login: a verification-less credential would register fine and then never sign in.
      residentKey: 'required',
      userVerification: 'required',
    },
  });
  c.header(
    'Set-Cookie',
    await issueCeremonyCookie({ challenge: options.challenge, purpose: 'reg', userId }, c.env)
  );
  return c.json(options);
});

passkeyRoutes.post('/api/auth/passkeys/register/verify', requireAuth, requireProof, async (c) => {
  const userId = c.get('userId');
  const ceremony = await readCeremony(c.req.raw, c.env, 'reg');
  if (!ceremony || ceremony.userId !== userId) {
    return c.json({ error: ACCOUNT_ANSWERS.passkeyExpired }, 401);
  }
  const body = (await c.req.json().catch(() => ({}))) as {
    response?: RegistrationResponseJSON;
    name?: string;
  };
  if (!body.response) return c.json({ error: 'Missing response' }, 400);
  const rp = rpConfig(c.env);
  if (!rp) return c.json({ error: 'Auth not configured' }, 500);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: ceremony.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      // Mirrors login: a credential registered without user verification could never sign in.
      requireUserVerification: true,
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified || !verification.registrationInfo) {
    return c.json({ error: ACCOUNT_ANSWERS.passkeyNotVerified }, 400);
  }
  const { credential, credentialBackedUp } = verification.registrationInfo;
  const name = (body.name ?? '').trim().slice(0, 60) || null;
  const bound = boundTo(c);
  try {
    const written = await c.env.DB.prepare(
      `INSERT INTO webauthn_credentials (id, user_id, public_key, counter, transports, device_name, backed_up)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${SAME_TOKEN_VERSION}`
    )
      .bind(
        credential.id,
        userId,
        b64urlEncode(credential.publicKey),
        credential.counter,
        credential.transports ? JSON.stringify(credential.transports) : null,
        name,
        credentialBackedUp ? 1 : 0,
        bound.userId,
        bound.tokenVersion
      )
      .run();
    if ((written.meta.changes ?? 0) === 0) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  } catch (err) {
    // The ceremony cookie lives 300s and a browser can double-submit; the credential id is the
    // primary key, so the second write must answer cleanly rather than leak a D1 error string.
    if (String(err).includes('UNIQUE')) {
      return c.json({ error: ACCOUNT_ANSWERS.passkeyKnown }, 409);
    }
    throw err;
  }
  c.header('Set-Cookie', cookie(WEBAUTHN_COOKIE, '', 0, c.env));
  return c.json({ ok: true, id: credential.id, name });
});

passkeyRoutes.get('/api/auth/passkeys', requireAuth, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, device_name AS name, backed_up, created_at, last_used_at
     FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at`
  )
    .bind(c.get('userId'))
    .all();
  return c.json({ passkeys: rows.results });
});

passkeyRoutes.delete('/api/auth/passkeys/:id', requireAuth, requireProof, async (c) => {
  const res = await c.env.DB.prepare(
    'DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?'
  )
    .bind(c.req.param('id'), c.get('userId'))
    .run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: NOT_FOUND.any }, 404);
  return c.json({ ok: true });
});

// ── Login (no session yet) ────────────────────────────────────────────────────

passkeyRoutes.post('/api/auth/passkeys/login/options', async (c) => {
  const rl = await passkeyOptionsLimit(c);
  if (rl) return rl;
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const rp = rpConfig(c.env);
  if (!rp) return c.json({ error: 'Auth not configured' }, 500);
  const options = await generateAuthenticationOptions({
    rpID: rp.id,
    // Required, not preferred: UV is what lets a passkey stand in for password + TOTP.
    userVerification: 'required',
  });
  c.header(
    'Set-Cookie',
    await issueCeremonyCookie({ challenge: options.challenge, purpose: 'auth' }, c.env)
  );
  return c.json(options);
});

passkeyRoutes.post('/api/auth/passkeys/login/verify', async (c) => {
  // It names the session (its id and end key) or the account: no cache keeps it.
  c.header('Cache-Control', 'no-store');
  const rl = await passkeyVerifyLimit(c);
  if (rl) return rl;
  if (!c.env.JWT_SECRET) return c.json({ error: 'Auth not configured' }, 500);
  const ceremony = await readCeremony(c.req.raw, c.env, 'auth');
  if (!ceremony) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'passkey_challenge_missing' });
    return c.json({ error: ACCOUNT_ANSWERS.signInExpired }, 401);
  }
  const body = (await c.req.json().catch(() => ({}))) as { response?: AuthenticationResponseJSON };
  if (!body.response?.rawId) return c.json({ error: 'Missing response' }, 400);

  // token_version is read with the credential: the session is bound to it.
  const row = await c.env.DB.prepare(
    `SELECT c.id, c.user_id, c.public_key, c.counter, c.transports, u.token_version
     FROM webauthn_credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?`
  )
    .bind(body.response.rawId)
    .first<CredentialRow & { user_id: number; token_version: number }>();
  if (!row) {
    logAuthEvent(c, { event: 'login', outcome: 'denied', reason: 'passkey_unknown' });
    return c.json({ error: ACCOUNT_ANSWERS.passkeyUnknown }, 401);
  }
  const rp = rpConfig(c.env);
  if (!rp) return c.json({ error: 'Auth not configured' }, 500);
  const checked = await checkAssertion(rp, row, body.response, ceremony.challenge);
  if (!checked.ok) {
    logAuthEvent(c, {
      event: 'login',
      outcome: 'denied',
      reason: checked.why,
      userId: row.user_id,
    });
    return c.json({ error: ACCOUNT_ANSWERS.passkeyNotVerified }, 401);
  }
  await keepUse(c.env, row.id, checked.counter);
  const user = await c.env.DB.prepare('SELECT id, email FROM users WHERE id = ?')
    .bind(row.user_id)
    .first<{ id: number; email: string | null }>();
  if (!user) return c.json({ error: ACCOUNT_ANSWERS.passkeyUnknown }, 401);
  // No TOTP challenge on purpose — a user-verified passkey is already two factors (see module doc).
  const session = await issueSession(
    c.env,
    { userId: user.id, provider: 'passkey', tokenVersion: row.token_version },
    { userAgent: c.req.header('user-agent') ?? null, ip: clientIp(c) }
  );
  c.header('Set-Cookie', cookie(WEBAUTHN_COOKIE, '', 0, c.env), { append: true });
  if (!session) return c.json({ error: ACCOUNT_ANSWERS.tryAgain }, 409);
  logAuthEvent(c, {
    event: 'login',
    outcome: 'ok',
    reason: 'passkey',
    userId: user.id,
    email: user.email,
  });
  sendSession(c, c.env, session.cookie);
  return c.json({
    id: user.id,
    email: user.email,
    session_id: session.sessionId,
    end_key: session.endKey,
  });
});
