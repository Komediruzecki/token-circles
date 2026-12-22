/**
 * Email sign-in codes: mint a 6-digit code (stored hashed, mailed to the user), verify it once.
 *
 * The code space is only 10^6, so the security lives in the layers around it: the verify step is
 * addressed to ONE row (the one whose handle the requesting browser holds as its cookie; the row
 * keeps only the handle's hash), each row burns after LOGIN_CODE_MAX_ATTEMPTS wrong guesses, codes
 * are single-use with a 10-minute TTL, and the route adds a per-IP rate limit. A new request does
 * NOT invalidate codes already in flight — that would let anyone kill the code a user is busy
 * typing just by firing /request for their address — instead the live set is capped at
 * MAX_ACTIVE_CODES, oldest pruned first.
 *
 * The same codes prove who a signed-in session is (reauth.ts). Such a code belongs to the session
 * that asked for it (`session_id`, migration 0074) and has no handle, so signing in never finds
 * it, and a proof never finds a sign-in code. Each kind has its own live set.
 */
import { b64urlEncode } from './auth';

export const LOGIN_CODE_TTL_MINUTES = 10;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
const MAX_ACTIVE_CODES = 3;
/** How many values of the cookie one check looks up. A browser normally sends one. */
const MAX_HANDLES = 4;

interface CodeEnv {
  DB: D1Database;
}

async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The handle of one code request: 32 random bytes, base64url. The browser holds it as its cookie
 * and the code's row keeps its SHA-256 hash, so the handle is the only way to that row.
 */
export function newCodeHandle(): string {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

/** Rejection sampling keeps every code exactly equally likely (2^32 % 10^6 != 0). */
export function generateLoginCode(): string {
  const LIMIT = 4_294_000_000; // largest multiple of 10^6 that fits in a uint32
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < LIMIT) return String(buf[0]! % 1_000_000).padStart(6, '0');
  }
}

/** Store a fresh code, and prune the oldest live ones of its kind: `kind` binds `kindValues`. */
async function storeCode(
  env: CodeEnv,
  row: { userId: number; email: string; handleHash: string | null; sessionId: string | null },
  kind: string,
  kindValues: readonly (string | number)[]
): Promise<{ code: string; id: number }> {
  const code = generateLoginCode();
  const res = await env.DB.prepare(
    `INSERT INTO login_codes (user_id, email, code_hash, handle_hash, session_id, expires_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', '+${LOGIN_CODE_TTL_MINUTES} minutes'))`
  )
    .bind(row.userId, row.email, await sha256Hex(code), row.handleHash, row.sessionId)
    .run();
  const id = res.meta.last_row_id as number;
  // Cap the live set instead of wiping it: the newest MAX_ACTIVE_CODES stay valid.
  await env.DB.prepare(
    `DELETE FROM login_codes
     WHERE ${kind} AND used_at IS NULL
       AND id NOT IN (
         SELECT id FROM login_codes WHERE ${kind} AND used_at IS NULL
         ORDER BY id DESC LIMIT ${MAX_ACTIVE_CODES}
       )`
  )
    .bind(...kindValues, ...kindValues)
    .run();
  return { code, id };
}

/**
 * Mint a fresh sign-in code for the request whose handle is `handle`, and return the RAW code plus
 * its row id. The caller mails the code; only the hashes of the code and the handle touch the
 * database.
 */
export async function createLoginCode(
  env: CodeEnv,
  userId: number,
  email: string,
  handle: string
): Promise<{ code: string; id: number }> {
  return storeCode(
    env,
    { userId, email, handleHash: await sha256Hex(handle), sessionId: null },
    'user_id = ? AND session_id IS NULL',
    [userId]
  );
}

/** Mint a fresh code that proves who `sessionId` is, a session of `userId` whose address is `email`. */
export async function createProofCode(
  env: CodeEnv,
  userId: number,
  email: string,
  sessionId: string
): Promise<{ code: string; id: number }> {
  return storeCode(env, { userId, email, handleHash: null, sessionId }, 'session_id = ?', [
    sessionId,
  ]);
}

/** A live proof code of `sessionId`, minted for `email` (binds the session, then the address). */
const LIVE_PROOF_CODE = `session_id = ? AND email = ? AND used_at IS NULL
       AND expires_at > datetime('now') AND attempts < ${LOGIN_CODE_MAX_ATTEMPTS}`;

/**
 * The row of the live code `sessionId` was mailed at `email` that `code` matches, or null. Any of
 * its live codes does: one mail can overtake another. Nothing is spent or counted yet, as a proof
 * can need a second code that has to match too: then the caller spends it (spendLoginCode), and
 * after a proof that did not hold it counts the try (countProofTry).
 */
export async function matchProofCode(
  env: CodeEnv,
  sessionId: string,
  email: string,
  code: string
): Promise<number | null> {
  const row = await env.DB.prepare(
    `SELECT id FROM login_codes WHERE ${LIVE_PROOF_CODE} AND code_hash = ? ORDER BY id DESC LIMIT 1`
  )
    .bind(sessionId, email, await sha256Hex(code))
    .first<{ id: number }>();
  return row?.id ?? null;
}

/**
 * Count a try that did not hold on each live code of `sessionId`. Each was tried, so each burns
 * after LOGIN_CODE_MAX_ATTEMPTS, as a sign-in code does.
 */
export async function countProofTry(env: CodeEnv, sessionId: string, email: string): Promise<void> {
  await env.DB.prepare(`UPDATE login_codes SET attempts = attempts + 1 WHERE ${LIVE_PROOF_CODE}`)
    .bind(sessionId, email)
    .run();
}

/** Spend a code: true for exactly one caller, while the code has not burned. */
export async function spendLoginCode(env: CodeEnv, id: number): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE login_codes SET used_at = datetime('now')
     WHERE id = ? AND used_at IS NULL AND attempts < ${LOGIN_CODE_MAX_ATTEMPTS}`
  )
    .bind(id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/**
 * Consume a code — addressed to one specific row, the one whose handle the caller's cookie holds
 * (`handles`: every value the request carries for it), minted for `email`. Returns the user id
 * exactly once for a live match, null otherwise. A wrong guess increments the row's attempt
 * counter; at LOGIN_CODE_MAX_ATTEMPTS the row stops matching forever. The claiming UPDATE is the
 * atomic gate, so a double submit cannot sign in twice.
 */
export async function verifyLoginCode(
  env: CodeEnv,
  handles: string[],
  email: string,
  code: string
): Promise<number | null> {
  if (!/^\d{6}$/.test(code) || handles.length === 0) return null;
  const hash = await sha256Hex(code);
  const handleHashes = await Promise.all(handles.slice(0, MAX_HANDLES).map(sha256Hex));
  const row = await env.DB.prepare(
    `SELECT id, user_id, code_hash FROM login_codes
     WHERE handle_hash IN (${handleHashes.map(() => '?').join(', ')}) AND email = ?
       AND used_at IS NULL AND expires_at > datetime('now')
       AND attempts < ${LOGIN_CODE_MAX_ATTEMPTS}
     ORDER BY id DESC LIMIT 1`
  )
    .bind(...handleHashes, email)
    .first<{ id: number; user_id: number; code_hash: string }>();
  if (!row || row.code_hash !== hash) {
    // A wrong code counts one more try on its row. A cookie that finds no live code runs the same
    // update, which matches no row.
    await env.DB.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?')
      .bind(row?.id ?? null)
      .run();
    return null;
  }
  return (await spendLoginCode(env, row.id)) ? row.user_id : null;
}
