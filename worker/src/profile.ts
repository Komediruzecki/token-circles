import type { Context } from 'hono';
import type { AppEnv } from './index';
import { HttpError } from './http';
import { defaultCategoryInserts } from './profileData';
import {
  PROFILE_GONE_REFUSAL,
  SUMMARY_ONLY_REFUSAL,
  TOTALS_ONLY_WRITE_REFUSAL,
  VIEW_ONLY_REFUSAL,
} from '../../shared/householdAccess';

// Worker analog of backend/middleware/profile.js. Data is scoped by profile_id;
// the active profile comes from the X-Profile-Id header and MUST be accessible to
// the authenticated user (c.get('userId'), set by requireAuth) — either owned by
// the user or shared with them via a multi-user household.

export type ProfileAccessMode = 'summary' | 'read' | 'write';

// The app recognises this refusal by its words (frontend/src/core/loadFailure.ts), so both read
// them from shared/householdAccess.ts.
const SUMMARY_ONLY_FORBIDDEN = SUMMARY_ONLY_REFUSAL;

/** The visibilities that give a member of the profile's household each kind of access. */
const MEMBER_VISIBILITIES: Record<ProfileAccessMode, readonly string[]> = {
  summary: ['household_summary', 'household_view', 'household_shared'],
  read: ['household_view', 'household_shared'],
  write: ['household_shared'],
};

function visibilityClause(mode: ProfileAccessMode): string {
  return `p.visibility IN (${MEMBER_VISIBILITIES[mode].map((v) => `'${v}'`).join(', ')})`;
}

/**
 * Centralized profile authorization check (Plan C):
 * - Owner (`profiles.user_id = userId`) always has `'summary'`, `'read'`, and `'write'` access.
 * - A member of the profile's household (`household_members`) has:
 *     - `'summary'`, `'read'`, and `'write'` access when `profiles.visibility = 'household_shared'`
 *       (View and edit)
 *     - `'summary'` and `'read'` access when `profiles.visibility = 'household_view'` (View only:
 *       every record, no change)
 *     - `'summary'` access ONLY (aggregate totals/charts) when `profiles.visibility = 'household_summary'`
 *       (Totals only)
 *     - NO access when `profiles.visibility = 'private'` (or `household_id IS NULL`).
 * The actions that empty a whole profile stay with its owner whatever it gives (`ownsProfile`).
 */
export async function canAccessProfile(
  d1: D1Database,
  userId: number,
  profileId: number,
  mode: ProfileAccessMode
): Promise<boolean> {
  if (!Number.isInteger(profileId) || profileId <= 0) return false;
  const visClause = visibilityClause(mode);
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

/** All profile IDs accessible to `userId` under the given access mode (`'summary'`, `'read'`, or `'write'`). */
export async function getAccessibleProfileIds(
  d1: D1Database,
  userId: number,
  mode: ProfileAccessMode
): Promise<number[]> {
  const visClause = visibilityClause(mode);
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

/**
 * Whether `userId` owns the profile, not just reaches it through a household. The actions that
 * empty a whole profile (resetting its data, deleting all its transactions, resetting its
 * categories) are the owner's alone; a member with write access works one record at a time.
 */
export async function ownsProfile(
  d1: D1Database,
  userId: number,
  profileId: number
): Promise<boolean> {
  const row = await d1
    .prepare('SELECT 1 AS ok FROM profiles WHERE id = ? AND user_id = ?')
    .bind(profileId, userId)
    .first<{ ok: number }>();
  return Boolean(row);
}

/** The user's first profile, lazily creating a default one if they have none. Accounts created
 *  before profile-seeding (and any edge case) get a profile here instead of 403-ing every route.
 *  An account deleted while its request was running gets the 401 its next request will. */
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
      "INSERT OR IGNORE INTO profiles (name, user_id) SELECT 'Personal Profile', u.id FROM users u WHERE u.id = ?"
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
  if (!p) throw new HttpError(401, 'Unauthorized');
  return p.id;
}

/** Resolve + authorize the active profile. An ABSENT X-Profile-Id gracefully falls back to the
 *  user's first profile (created if needed) — a stale/missing id in the browser must never 403 the
 *  whole app on read. A write (POST/PUT/PATCH/DELETE) that names a profile the user cannot write to
 *  is rejected with 403: with VIEW_ONLY_REFUSAL on a profile shared with them as View only,
 *  TOTALS_ONLY_WRITE_REFUSAL on one shared as Totals only, and PROFILE_GONE_REFUSAL on one they do
 *  not reach at all (deleted, or no longer shared). A write never falls back to another profile:
 *  the app names the profile that owns the row it changes, which need not be the active one, so a
 *  fallback would change the wrong profile's rows. A raw-record read
 *  (`readMode = 'read'`) targeting a `household_summary` profile is explicitly rejected with 403
 *  instead of silently falling back to another profile. */
export async function getProfileId(
  c: Context<AppEnv>,
  readMode: 'read' | 'summary' = 'read'
): Promise<number> {
  const userId = c.get('userId');
  const trimmed = (c.req.header('X-Profile-Id') ?? '').trim();
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method.toUpperCase());
  const mode: ProfileAccessMode = isWrite ? 'write' : readMode;
  if (trimmed !== '') {
    const id = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : NaN;
    if (Number.isFinite(id)) {
      if (await canAccessProfile(c.env.DB, userId, id, mode)) {
        return id;
      }
      // Explicitly targeting a household_summary profile on a raw-record read -> 403.
      if (
        !isWrite &&
        readMode === 'read' &&
        (await canAccessProfile(c.env.DB, userId, id, 'summary'))
      ) {
        throw new HttpError(403, SUMMARY_ONLY_FORBIDDEN);
      }
    }
    // Header is present but malformed or names a profile this user cannot write.
    if (isWrite) {
      // A member who sees the profile, but may not change it, is told so and what to ask for.
      if (Number.isFinite(id) && (await canAccessProfile(c.env.DB, userId, id, 'read'))) {
        throw new HttpError(403, VIEW_ONLY_REFUSAL);
      }
      if (Number.isFinite(id) && (await canAccessProfile(c.env.DB, userId, id, 'summary'))) {
        throw new HttpError(403, TOTALS_ONLY_WRITE_REFUSAL);
      }
      throw new HttpError(403, PROFILE_GONE_REFUSAL);
    }
  }
  return ensureProfile(c);
}

function parseProfileIdsHeader(header: string | undefined): number[] {
  if (!header) return [];
  try {
    const parsed = JSON.parse(header);
    if (Array.isArray(parsed)) {
      return [
        ...new Set(
          parsed.map((x) => parseInt(String(x), 10)).filter((n) => Number.isInteger(n) && n > 0)
        ),
      ];
    }
  } catch {
    /* fall through to single-profile */
  }
  return [];
}

/** Multiple profiles (X-Profile-Ids JSON array) for cross-profile reads; deduplicated.
 *  Defaults to `'read'` (owned, `household_view` and `household_shared`), blocking raw reads on
 *  `household_summary`.
 *  Aggregate/summary endpoints pass `'summary'` (or call `getSummaryProfileIds`). */
export async function getProfileIds(
  c: Context<AppEnv>,
  readMode: 'read' | 'summary' = 'read'
): Promise<number[]> {
  const userId = c.get('userId');
  const ids = parseProfileIdsHeader(c.req.header('X-Profile-Ids'));
  if (ids.length === 0) return [await getProfileId(c, readMode)];

  const allowed = new Set(await getAccessibleProfileIds(c.env.DB, userId, readMode));
  const kept = ids.filter((id) => allowed.has(id));
  if (kept.length > 0) return kept;

  // If the caller explicitly requested only household_summary profile(s) on a raw-record endpoint,
  // reject with 403 rather than silently falling back to another profile's private records.
  if (readMode === 'read') {
    const summaryAllowed = new Set(await getAccessibleProfileIds(c.env.DB, userId, 'summary'));
    if (ids.some((id) => summaryAllowed.has(id))) {
      throw new HttpError(403, SUMMARY_ONLY_FORBIDDEN);
    }
  }

  // Drop stale/unauthorized ids instead of 403-ing; fall back to the primary profile if none remain.
  return [await getProfileId(c, readMode)];
}

/** Cross-profile IDs for aggregate/summary routes (Dashboard, Analytics, P&L Reports). Includes
 *  `household_summary` profiles alongside owned, `household_view` and `household_shared` ones. */
export async function getSummaryProfileIds(c: Context<AppEnv>): Promise<number[]> {
  return getProfileIds(c, 'summary');
}

/** Subset of requested profile IDs that permit reading individual records (owned, `household_view`
 *  and `household_shared`, excluding `household_summary`). Returns `[]` when only summary profiles
 *  are selected so mixed summary endpoints (like `/api/dashboard`) can still return aggregates with
 *  empty detail lists. */
export async function getDetailProfileIds(c: Context<AppEnv>): Promise<number[]> {
  const userId = c.get('userId');
  const ids = parseProfileIdsHeader(c.req.header('X-Profile-Ids'));
  const allowed = new Set(await getAccessibleProfileIds(c.env.DB, userId, 'read'));
  if (ids.length > 0) {
    const kept = ids.filter((id) => allowed.has(id));
    if (kept.length > 0) return kept;
    const summaryAllowed = new Set(await getAccessibleProfileIds(c.env.DB, userId, 'summary'));
    if (ids.some((id) => summaryAllowed.has(id))) return [];
    return [await ensureProfile(c)];
  }
  const trimmed = (c.req.header('X-Profile-Id') ?? '').trim();
  if (trimmed !== '') {
    const id = /^\d+$/.test(trimmed) ? parseInt(trimmed, 10) : NaN;
    if (Number.isFinite(id)) {
      if (allowed.has(id)) return [id];
      if (await canAccessProfile(c.env.DB, userId, id, 'summary')) return [];
    }
  }
  return [await ensureProfile(c)];
}
