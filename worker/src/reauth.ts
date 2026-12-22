/**
 * Asking again who someone is before their account changes.
 *
 * `auth_sessions.proved_at` (migration 0074) is when a session last proved who it is: at its
 * sign-in, and by POST /api/auth/reauth since (routes/reauth.ts). It counts for REAUTH_MINUTES,
 * for that session alone. A request that adds or removes a way into the account, moves it to
 * another address, ends every session or deletes it needs a fresh one (proofNeeded, requireProof),
 * and answers 403 REAUTH_REQUIRED without it, before it changes anything. Reading never asks, and
 * neither does what only takes a way in away: revoking an API token, ending one session, signing
 * out.
 *
 * A new password (routes/auth.ts) takes the proof away from every session of the account, and
 * signing out everywhere takes the sessions themselves.
 *
 * An API token never gets this far: these routes sign in with the session cookie alone.
 */
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, Env } from './index';
import { b64urlDecode, b64urlEncode, boundTo, SAME_TOKEN_VERSION } from './auth';
import { derivedHmacKey } from './derived-key';
import { rateLimit } from './ratelimit';
import { REAUTH_MINUTES, REAUTH_REQUIRED } from '../../shared/reauth';

/**
 * The 403 to answer when the request's session has no fresh proof, or null when it has one. For a
 * route that knows only halfway whether it needs one, after requireAuth.
 */
export async function proofNeeded(c: Context<AppEnv>): Promise<Response | null> {
  // A token from before the sessions table has no row to hold a proof, so it is always asked.
  const sessionId = c.get('sessionId');
  const proved =
    sessionId !== undefined &&
    (await c.env.DB.prepare(
      `SELECT 1 AS ok FROM auth_sessions
       WHERE id = ? AND user_id = ? AND proved_at > datetime('now', '-${REAUTH_MINUTES} minutes')`
    )
      .bind(sessionId, c.get('userId'))
      .first()) !== null;
  return proved ? null : c.json(REAUTH_REQUIRED, 403);
}

/** proofNeeded as middleware, after requireAuth, for a route that always needs a fresh proof. */
export const requireProof: MiddlewareHandler<AppEnv> = async (c, next) => {
  const asked = await proofNeeded(c);
  if (asked) return asked;
  await next();
};

/**
 * Keep the proof the request's session has just made. False when the session is gone or the
 * account has moved on since the request was checked (SAME_TOKEN_VERSION), and then nothing is.
 */
export async function keepProof(c: Context<AppEnv>, sessionId: string): Promise<boolean> {
  const { userId, tokenVersion } = boundTo(c);
  const kept = await c.env.DB.prepare(
    `UPDATE auth_sessions SET proved_at = datetime('now')
     WHERE id = ? AND user_id = ? AND ${SAME_TOKEN_VERSION}`
  )
    .bind(sessionId, userId, userId, tokenVersion)
    .run();
  return (kept.meta.changes ?? 0) > 0;
}

// ── The challenge a passkey signs ─────────────────────────────────────────────
//
// It carries its own check: when it runs out and a random id, signed with the session it was made
// for. So there is nothing to keep between the question and the answer, two tabs can each have
// one, and it holds for that session and for this alone. The key is its own (derived-key.ts), so a
// challenge made for signing in, which lives in a signed cookie (routes/passkeys.ts), never
// verifies here, and one made here is in no such cookie.

/** The HKDF label of the key that signs these challenges. */
const CHALLENGE_KEY_LABEL = 'token-circles reauth-challenge v1';
/** How long a passkey prompt may take. */
export const PROOF_CHALLENGE_SECONDS = 300;

/** Whose proof it is. */
export interface ProofFor {
  userId: number;
  sessionId: string;
}

async function challengeMac(env: Env, signed: string, who: ProofFor): Promise<string> {
  if (!env.JWT_SECRET) throw new Error('Auth not configured');
  const key = await derivedHmacKey(env.JWT_SECRET, CHALLENGE_KEY_LABEL, env.APP_ENV);
  const bytes = new TextEncoder().encode(`${signed}.${who.userId}.${who.sessionId}`);
  return b64urlEncode(await crypto.subtle.sign('HMAC', key, bytes));
}

/** A challenge for `who`'s passkey: `exp.id.signature`, as text. */
export async function newProofChallenge(env: Env, who: ProofFor): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + PROOF_CHALLENGE_SECONDS;
  const signed = `${exp}.${b64urlEncode(crypto.getRandomValues(new Uint8Array(16)))}`;
  return `${signed}.${await challengeMac(env, signed, who)}`;
}

/**
 * The id of a challenge a passkey signed (base64url, as the browser returns it), or null when it
 * was not made for `who` or has run out.
 */
export async function readProofChallenge(
  env: Env,
  who: ProofFor,
  signedChallenge: string
): Promise<string | null> {
  let text: string;
  try {
    text = new TextDecoder().decode(b64urlDecode(signedChallenge));
  } catch {
    return null;
  }
  const [exp, id, mac, ...rest] = text.split('.');
  if (!exp || !id || !mac || rest.length > 0) return null;
  const expected = await challengeMac(env, `${exp}.${id}`, who);
  if (mac.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return null;
  return Number(exp) < Math.floor(Date.now() / 1000) ? null : id;
}

/**
 * Use a challenge up: true once, false for every answer to it after that. Counted as the sign-in's
 * login check is (login-check.ts), in rate_limits under its own id, which the sweep clears once it
 * has run out anyway.
 */
export async function useUpProofChallenge(env: Env, id: string): Promise<boolean> {
  return (await rateLimit(env, `reauth-challenge:${id}`, 1, PROOF_CHALLENGE_SECONDS)).ok;
}
