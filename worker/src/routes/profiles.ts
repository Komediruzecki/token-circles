import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId, ensureProfile } from '../profile';
import { accept, HttpError, refuse } from '../http';
import { enforce } from '../ratelimit';
import { getUserPlan } from '../plan';
import { planLimit } from '../plans';
import * as db from '../db';
import { clearProfileData, defaultCategoryInserts } from '../profileData';
import {
  checkProfileCreate,
  checkProfileRename,
  clashingProfileName,
  profileNameTaken,
  renamesProfile,
} from '../../../shared/profileSchema';
import { PROFILE_MESSAGES } from '../../../shared/profileSchema.messages';
import { readCurrencyCode } from '../../../shared/settingsSchema';

// Profile management — full port of backend/routes/profiles.js. Profiles belong to the
// authenticated user (UNIQUE(user_id, name)); data is scoped by profile_id.
export const profilesRoutes = new Hono<AppEnv>();

async function assertOwned(c: Context<AppEnv>, pid: number): Promise<void> {
  const userId = c.get('userId');
  const owned = await db.first(
    c.env.DB,
    'SELECT id FROM profiles WHERE id = ? AND user_id = ?',
    pid,
    userId
  );
  if (!owned) throw new HttpError(404, PROFILE_MESSAGES.notFound);
}

/** The person's profiles, for the duplicate-name check. */
async function ownProfiles(c: Context<AppEnv>): Promise<{ id: number; name: string }[]> {
  return db.all<{ id: number; name: string }>(
    c.env.DB,
    'SELECT id, name FROM profiles WHERE user_id = ? ORDER BY id',
    c.get('userId')
  );
}

// GET — the user's owned profiles plus household-shared profiles accessible to them, with
// per-profile counts (Settings household view and setup read them). Counting reads every
// transaction there is, so the app's own list, read at each start, asks without: `counts=0`.
profilesRoutes.get('/api/profiles', requireAuth, async (c) => {
  const userId = c.get('userId');
  await ensureProfile(c); // never return an empty list — old/profile-less accounts get a default
  const counts =
    c.req.query('counts') === '0'
      ? ''
      : `(SELECT COUNT(*) FROM transactions t WHERE t.profile_id = p.id) AS transaction_count,
       (SELECT COUNT(*) FROM accounts a WHERE a.profile_id = p.id) AS account_count,
       (SELECT COUNT(*) FROM budgets b WHERE b.profile_id = p.id) AS budget_count,`;
  const rows = await db.all<{ currency: string | null }>(
    c.env.DB,
    `SELECT p.id, p.name, p.user_id, p.created_at, p.household_id, p.visibility,
       CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS is_owner,
       h.name AS household_name,
       ${counts}
       (SELECT s.value FROM settings s WHERE s.key = 'currency' AND s.profile_id = p.id) AS currency
     FROM profiles p
     LEFT JOIN households h ON h.id = p.household_id
     WHERE p.user_id = ?
        OR (
          p.household_id IS NOT NULL
          AND p.visibility IN ('household_shared', 'household_view', 'household_summary')
          AND EXISTS (
            SELECT 1 FROM household_members hm
             WHERE hm.household_id = p.household_id AND hm.user_id = ?
          )
        )
     ORDER BY is_owner DESC, p.id`,
    userId,
    userId,
    userId
  );
  // Every device shows a profile's amounts in its base currency (frontend/src/core/shownCurrency.ts).
  return c.json(rows.map((row) => ({ ...row, currency: readCurrencyCode(row.currency) })));
});

// POST — create a profile. The rules and their words are shared/profileSchema.ts, which
// local-first and the profile dialog run too: a refused name answers 400 { error, fields }, and a
// person's profiles have different names, compared without case.
profilesRoutes.post('/api/profiles', requireAuth, async (c) => {
  const userId = c.get('userId');
  const { name } = accept(checkProfileCreate(await c.req.json().catch(() => ({}))));
  const taken = clashingProfileName(await ownProfiles(c), name);
  if (taken !== null) throw refuse(profileNameTaken(taken));
  // Per-plan profile cap (plans.ts; null = unlimited). Enforced with a conditional INSERT so two
  // concurrent creates can't both slip past a separate COUNT-then-INSERT check (TOCTOU): the row is
  // only inserted while the user is under the limit, and 0 rows changed means the cap was hit.
  const limit = planLimit(await getUserPlan(c), 'profiles');
  const insert =
    limit === null
      ? c.env.DB.prepare('INSERT INTO profiles (name, user_id) VALUES (?, ?)').bind(name, userId)
      : c.env.DB.prepare(
          `INSERT INTO profiles (name, user_id)
             SELECT ?, ? WHERE (SELECT COUNT(*) FROM profiles WHERE user_id = ?) < ?`
        ).bind(name, userId, userId, limit);
  // The new profile starts with the default categories, in the same batch (profileData.ts). Over
  // the cap nothing is inserted, so they find no profile to go into.
  const [res] = await db.batch(c.env.DB, [
    insert,
    ...defaultCategoryInserts(
      c.env.DB,
      'SELECT own.id FROM profiles own WHERE own.user_id = ? AND own.name = ?',
      userId,
      name
    ),
  ]);
  if (limit !== null && !res.meta.changes) {
    throw new HttpError(
      403,
      `Your plan allows up to ${limit} profile${limit === 1 ? '' : 's'}. Upgrade for more.`
    );
  }
  const id = res.meta.last_row_id as number;
  // The new profile as the list shows it, as local-first answers it: the client validates
  // `created_at`, and nothing reads the account's id here.
  const created = await db.first<{ created_at: string }>(
    c.env.DB,
    'SELECT created_at FROM profiles WHERE id = ?',
    id
  );
  return c.json(
    {
      id,
      name,
      created_at: created?.created_at ?? new Date().toISOString(),
      transaction_count: 0,
      account_count: 0,
      budget_count: 0,
    },
    201
  );
});

// PUT + PATCH — rename (shared handler). A rename is its name, checked like a new one, except
// that the stored name sent back, or only re-cased, is saved as it is (shared/profileSchema.ts).
// profiles(user_id, name) is UNIQUE: a clash is answered here, before the write.
const renameProfile = async (c: Context<AppEnv>) => {
  const userId = c.get('userId');
  const pid = parseInt(c.req.param('id') ?? '', 10);
  const profiles = await ownProfiles(c);
  const stored = profiles.find((p) => p.id === pid);
  if (!stored) throw new HttpError(404, PROFILE_MESSAGES.notFound);
  const { name } = accept(checkProfileRename(await c.req.json().catch(() => ({})), stored));
  const taken = clashingProfileName(profiles, name, pid, !renamesProfile(stored.name, name));
  if (taken !== null) throw refuse(profileNameTaken(taken));
  await db.run(
    c.env.DB,
    'UPDATE profiles SET name = ? WHERE id = ? AND user_id = ?',
    name,
    pid,
    userId
  );
  const updated = await db.first(
    c.env.DB,
    'SELECT id, name, created_at FROM profiles WHERE id = ?',
    pid
  );
  return c.json(updated);
};
profilesRoutes.put('/api/profiles/:id', requireAuth, renameProfile);
profilesRoutes.patch('/api/profiles/:id', requireAuth, renameProfile);

// DELETE — remove a profile and all its data (never the user's last profile).
profilesRoutes.delete('/api/profiles/:id', requireAuth, async (c) => {
  const userId = c.get('userId');
  const pid = parseInt(c.req.param('id') ?? '', 10);
  await assertOwned(c, pid);
  const count = await db.first<{ n: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS n FROM profiles WHERE user_id = ?',
    userId
  );
  if ((count?.n ?? 0) <= 1) throw new HttpError(400, PROFILE_MESSAGES.onlyProfile);
  await clearProfileData(c.env, [pid], {
    includeSettings: true,
    deleteProfilesForUserId: userId,
  });
  return c.json({ ok: true });
});

// DELETE — wipe the active profile's data, keep the profile, reseed default categories.
// Strictly owner-only: a shared household member cannot wipe the owner's entire profile.
profilesRoutes.delete('/api/profile/data', requireAuth, async (c) => {
  const rl = await enforce(c, `destroy:${c.get('userId')}`, 10, 3600);
  if (rl) return rl;
  const pid = await getProfileId(c);
  const owned = await db.first(
    c.env.DB,
    'SELECT id FROM profiles WHERE id = ? AND user_id = ?',
    pid,
    c.get('userId')
  );
  if (!owned) {
    throw new HttpError(403, 'Only the profile owner can reset all data for this profile');
  }
  await clearProfileData(c.env, [pid]);
  return c.json({ ok: true, message: 'Profile data reset successfully' });
});

// Retired. The three example profiles are local-first's browser demo, and the Danger Zone has
// offered "Reseed demo data" in local-first only since v5.10.0. This route did something else
// under the same name (cleared the active profile and gave it the default categories), so it
// answers 410 Gone for an old page instead, and changes nothing.
profilesRoutes.post('/api/profiles/reseed-demo', requireAuth, (c) =>
  c.json(
    {
      error:
        'The example profiles are part of browser-only mode. To start this profile over, clear its data in Settings.',
    },
    410
  )
);
