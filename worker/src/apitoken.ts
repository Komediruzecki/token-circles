import * as db from './db';
import { planHasFeature } from './plans';
import { EMAIL_UNCONFIRMED, emailUnconfirmed, SAME_TOKEN_VERSION, type Bound } from './auth';

// Personal access tokens. Bearer credentials for /mcp and /api/v1/*, and for nothing else --
// see requireToken (added alongside the middleware) for why that boundary is an allow-list
// rather than a deny-list.

export type Scope = 'read' | 'write' | 'import';
export const TOKEN_PREFIX = 'tc_pat_';

/** last_used_at is a "roughly when" field, so pay one write an hour for it, not one per request. */
const TOKEN_TOUCH_SECONDS = 3600;

export interface TokenIdentity {
  tokenId: string;
  userId: number;
  scopes: Scope[];
  defaultProfileId: number | null;
  /** The account waits for its confirm link (emailUnconfirmed): requireToken answers 403. */
  unconfirmed: boolean;
  /** users.time_zone: the calendar of a token request that sends no X-Time-Zone. */
  timeZone?: string | null;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** SHA-256 hex. Deliberately not a KDF -- see the comment in 0027_api_tokens.sql. */
export async function hashToken(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Inverse of the JSON.stringify in mintApiToken. One tolerance rule for stored scopes,
 * shared by the auth path and the listing: a row that does not hold an array of strings
 * degrades to no scopes rather than throwing.
 */
export function parseScopes(raw: string): Scope[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((s): s is Scope => typeof s === 'string');
  } catch {
    /* fall through */
  }
  return [];
}

interface MintOptions {
  name: string;
  scopes: Scope[];
  defaultProfileId?: number | null;
  expiresAt?: string | null;
}

interface Minted {
  id: string;
  secret: string;
  hint: string;
}

/**
 * Store a new token for `userId` and return its secret, the only time it exists in the clear.
 * With `opts.bound`, only while the account's token_version is still the one the request checked
 * (SAME_TOKEN_VERSION); null when nothing was written.
 */
export async function mintApiToken(
  DB: D1Database,
  userId: number,
  opts: MintOptions & { bound: Bound }
): Promise<Minted | null>;
export async function mintApiToken(
  DB: D1Database,
  userId: number,
  opts: MintOptions
): Promise<Minted>;
export async function mintApiToken(
  DB: D1Database,
  userId: number,
  opts: MintOptions & { bound?: Bound }
): Promise<Minted | null> {
  const random = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const secret = `${TOKEN_PREFIX}${random}`;
  const id = crypto.randomUUID();
  const row = {
    id,
    user_id: userId,
    name: opts.name,
    token_hash: await hashToken(secret),
    hint: random.slice(0, 8),
    scopes: JSON.stringify(opts.scopes),
    default_profile_id: opts.defaultProfileId ?? null,
    expires_at: opts.expiresAt ?? null,
  };
  if (opts.bound) {
    const columns = Object.keys(row);
    const written = await db.run(
      DB,
      `INSERT INTO api_tokens (${columns.join(', ')})
       SELECT ${columns.map(() => '?').join(', ')} WHERE ${SAME_TOKEN_VERSION}`,
      ...Object.values(row),
      opts.bound.userId,
      opts.bound.tokenVersion
    );
    if ((written.meta.changes ?? 0) === 0) return null;
  } else {
    await db.insert(DB, 'api_tokens', row);
  }
  return { id, secret, hint: random.slice(0, 8) };
}

/**
 * Whether a token's expiry has passed. One rule for signing in with a token and for counting
 * live tokens against a plan's limit. `expires_at` holds the string the client sent, which mint
 * checks with Date.parse, so it is read with Date here as well.
 */
export function tokenExpired(expiresAt: string | null): boolean {
  return !!expiresAt && new Date(expiresAt).getTime() <= Date.now();
}

/**
 * Resolve a raw secret to its identity, or null.
 *
 * Note what is NOT checked: users.token_version. That counter is the blunt instrument behind
 * "sign out everywhere", and applying it here would mean signing out a laptop silently stops a
 * nightly import routine. Revoking an API token is its own explicit action (revoked_at).
 */
export async function verifyApiToken(DB: D1Database, raw: string): Promise<TokenIdentity | null> {
  if (!raw.startsWith(TOKEN_PREFIX)) return null;
  const row = await db.first<{
    id: string;
    user_id: number;
    scopes: string;
    default_profile_id: number | null;
    expires_at: string | null;
    revoked_at: string | null;
    plan: string | null;
    email_verified: number | null;
    auth_provider: string | null;
    time_zone: string | null;
  }>(
    DB,
    `SELECT t.id, t.user_id, t.scopes, t.default_profile_id, t.expires_at, t.revoked_at, u.plan,
            u.email_verified, u.auth_provider, u.time_zone
       FROM api_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?`,
    await hashToken(raw)
  );
  if (!row || row.revoked_at) return null;
  if (tokenExpired(row.expires_at)) return null;
  // The plan is checked here, not only where tokens are minted, so a downgrade or a lapsed
  // subscription actually closes the API rather than leaving whatever was minted while paid
  // working forever. It is a joined column, so it costs no extra round trip.
  if (!planHasFeature(row.plan, 'apiAccess')) return null;

  // Conditional, so an active token costs one write per TOKEN_TOUCH_SECONDS rather than one per
  // request. Fire-and-forget: a failed touch must never fail the request.
  void db
    .run(
      DB,
      `UPDATE api_tokens SET last_used_at = datetime('now')
        WHERE id = ? AND (last_used_at IS NULL OR last_used_at <= datetime('now', ?))`,
      row.id,
      `-${TOKEN_TOUCH_SECONDS} seconds`
    )
    .catch(() => undefined);

  const scopes = parseScopes(row.scopes);
  return {
    tokenId: row.id,
    userId: row.user_id,
    scopes,
    defaultProfileId: row.default_profile_id,
    unconfirmed: emailUnconfirmed(row),
    timeZone: row.time_zone,
  };
}

// ── Middleware ────────────────────────────────────────────────────────────────
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv } from './index';
import { HttpError } from './http';
import { fallBackToStoredZone } from './local-date';

/**
 * Bearer auth for /mcp and /api/v1/* ONLY.
 *
 * This is deliberately a separate middleware rather than a new branch inside
 * authenticateRequest(): mounting it per-route is an allow-list, so a route is unreachable by
 * token until somebody deliberately mounts it. Teaching the global path to read the
 * Authorization header would be a deny-list, and a deny-list fails open on the next route added.
 */
export const requireToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const identity = raw ? await verifyApiToken(c.env.DB, raw) : null;
  if (!identity) return c.json({ error: 'Unauthorized' }, 401);
  // The token works again once its account confirms the address, as a session does.
  if (identity.unconfirmed) return c.json(EMAIL_UNCONFIRMED, 403);
  c.set('userId', identity.userId);
  c.set('token', identity);
  // A client that sends no X-Time-Zone (most MCP clients, a curl) is answered on the calendar of
  // the zone the person's app last sent.
  fallBackToStoredZone(c, identity.timeZone);
  await next();
};

/** 403 unless the calling token carries `scope`. */
export function assertScope(c: Context<AppEnv>, scope: Scope): void {
  const token = c.get('token');
  if (!token || !token.scopes.includes(scope)) {
    throw new HttpError(403, `This token lacks the "${scope}" scope.`);
  }
}
