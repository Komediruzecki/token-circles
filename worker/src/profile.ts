import type { Context } from 'hono';
import type { AppEnv } from './index';
import { HttpError } from './http';
import { defaultCategoryInserts } from './profileData';

// Worker analog of backend/middleware/profile.js. Data is scoped by profile_id;
// the active profile comes from the X-Profile-Id header and MUST be accessible to
// the authenticated user (c.get('userId'), set by requireAuth) — either owned by
// the user or shared with them via a multi-user household.

export type ProfileAccessMode = 'read' | 'write';

/**
 * Centralized profile authorization check (Plan C):
 * - Owner (`profiles.user_id = userId`) always has both `'read'` and `'write'` access.
 * - A member of the profile's household (`household_members`) has:
 *     - `'read'` and `'write'` access when `profiles.visibility = 'household_shared'`
 *     - `'read'` access ONLY when `profiles.visibility = 'household_summary'`
 *     - NO access when `profiles.visibility = 'private'` (or `household_id IS NULL`).
 */
export async function canAccessProfile(
  d1: D1Database,
  userId: number,
  profileId: number,
  mode: ProfileAccessMode
): Promise<boolean> {
  if (!Number.isInteger(profileId) || profileId <= 0) return false;
  const visClause =
    mode === 'write'
      ? "p.visibility = 'household_shared'"
      : "p.visibility IN ('household_shared', 'household_summary')";
  const row = await d1
    .prepare(
      `SELECT 1 AS ok
         FROM profiles p
        WHERE p.id = ?
          AND (
            p.user_id = ?
            OR (
              p.household_id IS NOT NULL
              AND ${visClause}
              AND EXISTS (
                SELECT 1 FROM household_members hm
                 WHERE hm.household_id = p.household_id AND hm.user_id = ?
              )
            )
          )
        LIMIT 1`
    )
    .bind(profileId, userId, userId)
    .first<{ ok: number }>();
  return Boolean(row);
}

/** All profile IDs accessible to `userId` under the given access mode (`'read'` or `'write'`). */
export async function getAccessibleProfileIds(
  d1: D1Database,
  userId: number,
  mode: ProfileAccessMode
): Promise<number[]> {
  const visClause =
    mode === 'write'
      ? "p.visibility = 'household_shared'"
      : "p.visibility IN ('household_shared', 'household_summary')";
  const rows = await d1
    .prepare(
      `SELECT p.id
         FROM profiles p
        WHERE p.user_id = ?
           OR (
             p.household_id IS NOT NULL
             AND ${visClause}
             AND EXISTS (
               SELECT 1 FROM household_members hm
                WHERE hm.household_id = p.household_id AND hm.user_id = ?
             )
           )
        ORDER BY p.id`
    )
    .bind(userId, userId)
    .all<{ id: number }>();
  return (rows.results ?? []).map((r) => r.id);
}

/** The user's first profile, lazily creating a default one if they have none. Accounts created
 *  before profile-seeding (and any edge case) get a profile here instead of 403-ing every route. */
export async function ensureProfile(c: Context<AppEnv>): Promise<number> {
  const userId = c.get('userId');
  let p = await c.env.DB.prepare('SELECT id FROM profiles WHERE user_id = ? ORDER BY id LIMIT 1')
    .bind(userId)
    .first<{ id: number }>();
  if (p) return p.id;
  // INSERT OR IGNORE + re-select avoids a UNIQUE(user_id,name) race when many profile-scoped
  // requests fire at once on first load. The default categories go in with it (profileData.ts);
  // each one is skipped when the profile has it already, so the losing request of a race adds none.
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (name, user_id) VALUES ('Personal Profile', ?)"
    ).bind(userId),
    ...defaultCategoryInserts(
      c.env.DB,
      "SELECT own.id FROM profiles own WHERE own.user_id = ? AND own.name = 'Personal Profile'",
      userId
    ),
  ]);
  p = await c.env.DB.prepare('SELECT id FROM profiles WHERE user_id = ? ORDER BY id LIMIT 1')
    .bind(userId)
    .first<{ id: number }>();
  if (!p) throw new HttpError(500, 'Failed to create a default profile');
  return p.id;
}

/** Resolve + authorize the active profile. An ABSENT X-Profile-Id gracefully falls back to the
 *  user's first profile (created if needed) — a stale/missing id in the browser must never 403 the
 *  whole app on read. But a write (POST/PUT/PATCH/DELETE) that names a specific profile the user
 *  cannot write to is rejected with a 403 rather than silently landing the data in a different
 *  profile (audit B3); a read with such a header still falls back. */
export async function getProfileId(c: Context<AppEnv>): Promise<number> {
  const userId = c.get('userId');
  const trimmed = (c.req.header('X-Profile-Id') ?? '').trim();
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method.toUpperCase());
  const mode: ProfileAccessMode = isWrite ? 'write' : 'read';
  if (trimmed !== '') {
    const id = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : NaN;
    if (Number.isFinite(id) && (await canAccessProfile(c.env.DB, userId, id, mode))) {
      return id;
    }
    // Header is present but malformed or names a profile this user cannot access.
    if (isWrite) {
      throw new HttpError(403, 'Profile does not belong to this user, or is invalid');
    }
  }
  return ensureProfile(c);
}

/** Multiple profiles (X-Profile-Ids JSON array) for cross-profile reads; all must be readable. */
export async function getProfileIds(c: Context<AppEnv>): Promise<number[]> {
  const userId = c.get('userId');
  const header = c.req.header('X-Profile-Ids');
  let ids: number[] = [];
  if (header) {
    try {
      const parsed = JSON.parse(header);
      if (Array.isArray(parsed))
        ids = parsed.map((x) => parseInt(String(x), 10)).filter((n) => Number.isFinite(n));
    } catch {
      /* fall through to single-profile */
    }
  }
  if (ids.length === 0) return [await getProfileId(c)];

  const allowed = new Set(await getAccessibleProfileIds(c.env.DB, userId, 'read'));
  const kept = ids.filter((id) => allowed.has(id));
  // Drop stale/unauthorized ids instead of 403-ing; fall back to the primary profile if none remain.
  return kept.length > 0 ? kept : [await getProfileId(c)];
}
