/**
 * What a backup keeps of who each profile is shared with, and of the account's own state.
 *
 * A restore replaces every profile, and the new ones start private. A profile the file shares
 * goes back to its household only while that household exists and the person restoring is in it;
 * otherwise it stays private and the answer names it (profiles_made_private). A restore never
 * makes a household, a member or an invite, so a file cannot attach a profile to a household its
 * owner does not belong to.
 *
 * Data that stayed in a browser for a while comes back with a file that says who the account shared
 * each profile with when it left. The account may have changed since, so the two have to agree.
 *
 * The account's state (user_state: the setup wizard's record, the tours seen, the Getting started
 * card) travels in the file and is merged over what the account holds, taking nothing back
 * (shared/accountState.ts restoredUserStateValue).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER = 7341;
const OTHER = 7342;
const JOINT = 73400;
const SECOND = 73401;
const STRANGERS = 73402;
let cookie = '';

const FINISHED = {
  step: 'done',
  started_at: '2026-11-01 09:00:00',
  finished_at: '2026-11-01 09:20:00',
  outcome: 'completed',
};
const UNFINISHED = {
  step: 'space',
  started_at: '2026-12-15 10:00:00',
  finished_at: null,
  outcome: null,
};

beforeEach(async () => {
  await env.DB.batch(
    [
      'DELETE FROM user_state WHERE user_id IN (?, ?)',
      // A profile names its household with no cascade, so the links go before the households.
      "UPDATE profiles SET household_id = NULL, visibility = 'private' WHERE user_id IN (?, ?)",
      'DELETE FROM household_invites WHERE household_id IN (SELECT id FROM households WHERE created_by IN (?, ?))',
      'DELETE FROM household_members WHERE user_id IN (?, ?)',
      'DELETE FROM households WHERE created_by IN (?, ?)',
      'DELETE FROM settings WHERE profile_id IN (SELECT id FROM profiles WHERE user_id IN (?, ?))',
      'DELETE FROM accounts WHERE profile_id IN (SELECT id FROM profiles WHERE user_id IN (?, ?))',
      'DELETE FROM profiles WHERE user_id IN (?, ?)',
      'DELETE FROM users WHERE id IN (?, ?)',
    ].map((sql) => env.DB.prepare(sql).bind(USER, OTHER))
  );
  await env.DB.prepare('DELETE FROM rate_limits').run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'sharing-backup@example.com', 'password', 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'sharing-backup-other@example.com', 'password', 1, 'advanced')"
    ).bind(OTHER),
    ...[JOINT, SECOND, STRANGERS].map((id) =>
      env.DB.prepare('INSERT INTO households (id, name, created_by) VALUES (?, ?, ?)').bind(
        id,
        `Household ${id}`,
        OTHER
      )
    ),
    ...[JOINT, SECOND, STRANGERS].map((id) =>
      env.DB.prepare(
        "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'owner')"
      ).bind(id, OTHER)
    ),
    // The person restoring is in two of the three households.
    ...[JOINT, SECOND].map((id) =>
      env.DB.prepare(
        "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'member')"
      ).bind(id, USER)
    ),
    env.DB.prepare(
      "INSERT INTO profiles (user_id, name, visibility, household_id) VALUES (?, 'Joint', 'household_shared', ?)"
    ).bind(USER, JOINT),
    env.DB.prepare(
      "INSERT INTO profiles (user_id, name, visibility, household_id) VALUES (?, 'Kids', 'household_view', ?)"
    ).bind(USER, SECOND),
    env.DB.prepare("INSERT INTO profiles (user_id, name) VALUES (?, 'Me')").bind(USER),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0];
});

function send(method: string, path: string, payload?: unknown) {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

async function backup(): Promise<Record<string, any>> {
  const taken = await send('GET', '/api/export');
  expect(taken.status).toBe(200);
  return (await taken.json()) as Record<string, any>;
}

async function restore(file: unknown): Promise<Record<string, any>> {
  const restored = await send('POST', '/api/import', file);
  expect(restored.status).toBe(200);
  return (await restored.json()) as Record<string, any>;
}

async function sharing() {
  const rows = await env.DB.prepare(
    'SELECT name, visibility, household_id FROM profiles WHERE user_id = ? ORDER BY name'
  )
    .bind(USER)
    .all();
  return rows.results;
}

/** Every household, member and invite there is: a restore adds none. */
async function householdRows() {
  const count = async (table: string) =>
    (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
  return {
    households: await count('households'),
    members: await count('household_members'),
    invites: await count('household_invites'),
  };
}

async function setState(key: string, value: unknown, updatedAt = '2026-12-01 08:00:00') {
  await env.DB.prepare(
    `INSERT INTO user_state (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind(USER, key, typeof value === 'string' ? value : JSON.stringify(value), updatedAt)
    .run();
}

async function stateRows() {
  const rows = await env.DB.prepare(
    'SELECT key, value, updated_at FROM user_state WHERE user_id = ? ORDER BY key'
  )
    .bind(USER)
    .all<{ key: string; value: string; updated_at: string }>();
  return rows.results;
}

async function state(): Promise<Record<string, unknown>> {
  return Object.fromEntries((await stateRows()).map((row) => [row.key, JSON.parse(row.value)]));
}

describe('a backup and who its profiles are shared with', () => {
  it('carries each profile with its sharing, and the account state as stored', async () => {
    await setState('onboarding', FINISHED);
    await setState('tours', { seen: ['dashboard'] });
    await setState('getting_started', { hidden: true });

    const file = await backup();

    expect(
      file.profiles.map((p: Record<string, unknown>) => [p.name, p.visibility, p.household_id])
    ).toEqual([
      ['Joint', 'household_shared', JOINT],
      ['Kids', 'household_view', SECOND],
      ['Me', 'private', null],
    ]);
    expect(file.userState).toEqual([
      { key: 'getting_started', value: '{"hidden":true}', updated_at: '2026-12-01 08:00:00' },
      { key: 'onboarding', value: JSON.stringify(FINISHED), updated_at: '2026-12-01 08:00:00' },
      { key: 'tours', value: '{"seen":["dashboard"]}', updated_at: '2026-12-01 08:00:00' },
    ]);
  });

  it('puts a shared profile back in its household while it exists and the person is in it', async () => {
    const file = await backup();
    const before = await householdRows();

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual([]);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'household_shared', household_id: JOINT },
      { name: 'Kids', visibility: 'household_view', household_id: SECOND },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
    expect(await householdRows()).toEqual(before);
  });

  it('brings a profile back private, and names it, when its household is gone', async () => {
    const file = await backup();
    // Deleted as the app deletes one (routes/households.ts): its profiles unlinked first.
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE profiles SET household_id = NULL, visibility = 'private' WHERE household_id = ?"
      ).bind(SECOND),
      env.DB.prepare('DELETE FROM households WHERE id = ?').bind(SECOND),
    ]);
    const before = await householdRows();

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Kids']);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'household_shared', household_id: JOINT },
      { name: 'Kids', visibility: 'private', household_id: null },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
    // The household is not made again, nor the person's place in it.
    expect(await householdRows()).toEqual(before);
  });

  it('brings a profile back private, and names it, when the person has left its household', async () => {
    const file = await backup();
    // Left as the app leaves one: the person's profiles there go private with them.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM household_members WHERE household_id = ? AND user_id = ?').bind(
        JOINT,
        USER
      ),
      env.DB.prepare(
        "UPDATE profiles SET household_id = NULL, visibility = 'private' WHERE household_id = ? AND user_id = ?"
      ).bind(JOINT, USER),
    ]);
    const before = await householdRows();

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Joint']);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'private', household_id: null },
      { name: 'Kids', visibility: 'household_view', household_id: SECOND },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
    expect(await householdRows()).toEqual(before);
  });

  it('never links a profile to a household the person is not in, or one there is none of', async () => {
    const file = await backup();
    // A file edited to name someone else's household, one that never existed, and a visibility
    // this Worker does not know.
    file.profiles[0].household_id = STRANGERS;
    file.profiles[1].household_id = 999_999;
    file.profiles[2].visibility = 'household_everything';
    const before = await householdRows();

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Joint', 'Kids', 'Me']);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'private', household_id: null },
      { name: 'Kids', visibility: 'private', household_id: null },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
    expect(await householdRows()).toEqual(before);
    const members = await env.DB.prepare(
      'SELECT household_id FROM household_members WHERE user_id = ?'
    )
      .bind(USER)
      .all();
    expect(members.results).toEqual(
      expect.arrayContaining([{ household_id: JOINT }, { household_id: SECOND }])
    );
    expect(members.results).toHaveLength(2);
  });

  it('brings every profile of a file made before sharing back private, and names none', async () => {
    const file = await backup();
    for (const profile of file.profiles) {
      delete profile.visibility;
      delete profile.household_id;
    }

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual([]);
    expect((await sharing()).map((p) => p.visibility)).toEqual(['private', 'private', 'private']);
  });
});

describe('what comes back from a browser, and who its profiles are shared with', () => {
  /** The account as a browser sends it back: the same data, and who shared what when it left. */
  async function fromBrowser(): Promise<Record<string, any>> {
    return { ...(await backup()), storage_mode: 'serverless' };
  }
  const share = (name: string, visibility: string, household: number | null) =>
    env.DB.prepare(
      'UPDATE profiles SET visibility = ?, household_id = ? WHERE user_id = ? AND name = ?'
    )
      .bind(visibility, household, USER, name)
      .run();

  it('stays shared while the account still shares it with the same household', async () => {
    const answer = await restore(await fromBrowser());

    expect(answer.profiles_made_private).toEqual([]);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'household_shared', household_id: JOINT },
      { name: 'Kids', visibility: 'household_view', household_id: SECOND },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
  });

  it('a profile made private meanwhile stays private, and nobody is told what they did', async () => {
    const file = await fromBrowser();
    await share('Joint', 'private', null);

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual([]);
    expect(await sharing()).toEqual([
      { name: 'Joint', visibility: 'private', household_id: null },
      { name: 'Kids', visibility: 'household_view', household_id: SECOND },
      { name: 'Me', visibility: 'private', household_id: null },
    ]);
  });

  it('is shared as far as the account shares it now, not as far as it did', async () => {
    const file = await fromBrowser();
    await share('Joint', 'household_summary', JOINT);

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual([]);
    expect((await sharing())[0]).toEqual({
      name: 'Joint',
      visibility: 'household_summary',
      household_id: JOINT,
    });
  });

  it('comes back private, and is named, when the account shares it with another household now', async () => {
    const file = await fromBrowser();
    await share('Joint', 'household_shared', SECOND);

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Joint']);
    expect((await sharing())[0]).toEqual({
      name: 'Joint',
      visibility: 'private',
      household_id: null,
    });
  });

  it('comes back private, and is named, when the account has no profile of that name now', async () => {
    const file = await fromBrowser();
    file.profiles[0].name = 'Quay';

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Quay']);
    expect((await sharing()).map((p) => [p.name, p.visibility])).toEqual([
      ['Kids', 'household_view'],
      ['Me', 'private'],
      ['Quay', 'private'],
    ]);
  });

  it("a browser's own profile is never shown to a household for its name, and the loss is said", async () => {
    const file = await fromBrowser();
    for (const profile of file.profiles) {
      delete profile.visibility;
      delete profile.household_id;
    }

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Joint', 'Kids']);
    expect((await sharing()).map((p) => p.visibility)).toEqual(['private', 'private', 'private']);
  });

  it('never keeps a household the person has left, whatever the account row still says', async () => {
    const file = await fromBrowser();
    await env.DB.prepare('DELETE FROM household_members WHERE household_id = ? AND user_id = ?')
      .bind(JOINT, USER)
      .run();

    const answer = await restore(file);

    expect(answer.profiles_made_private).toEqual(['Joint']);
    expect((await sharing())[0]).toEqual({
      name: 'Joint',
      visibility: 'private',
      household_id: null,
    });
  });
});

describe('a backup and the account state', () => {
  it('puts the state back into an account that holds none', async () => {
    await setState('onboarding', FINISHED);
    await setState('tours', { seen: ['dashboard', 'import'] });
    await setState('getting_started', { hidden: true });
    await setState('look', { theme: 'dusk' });
    await setState('badges', { view: 'classic' });
    const file = await backup();
    await env.DB.prepare('DELETE FROM user_state WHERE user_id = ?').bind(USER).run();

    await restore(file);

    expect(await state()).toEqual({
      onboarding: FINISHED,
      tours: { seen: ['dashboard', 'import'] },
      getting_started: { hidden: true },
      look: { theme: 'dusk' },
      badges: { view: 'classic' },
    });
  });

  it('finishes an unfinished wizard and keeps what either side had seen or hidden', async () => {
    await setState('onboarding', FINISHED);
    await setState('tours', { seen: ['dashboard'] });
    await setState('getting_started', { hidden: true });
    const file = await backup();
    // Since the backup: a new account whose wizard is open, a tour seen, the card shown.
    await setState('onboarding', UNFINISHED);
    await setState('tours', { seen: ['import'] });
    await setState('getting_started', { hidden: false });

    await restore(file);

    expect(await state()).toEqual({
      onboarding: FINISHED,
      tours: { seen: ['import', 'dashboard'] },
      getting_started: { hidden: true },
    });
  });

  it('moves an unfinished wizard to the further step and keeps when it began', async () => {
    await setState('onboarding', { ...UNFINISHED, step: 'import' });
    const file = await backup();
    await setState('onboarding', UNFINISHED);

    await restore(file);

    expect((await state()).onboarding).toEqual({ ...UNFINISHED, step: 'import' });
  });

  it('takes nothing back: a finished wizard, a tour seen, a hidden card and a theme stay as they are', async () => {
    await setState('onboarding', { ...UNFINISHED, step: 'account' });
    await setState('tours', { seen: ['dashboard'] });
    await setState('getting_started', { hidden: false });
    await setState('look', { theme: 'dusk' });
    await setState('badges', { view: 'classic' });
    const file = await backup();
    await setState('onboarding', FINISHED, '2026-12-10 12:00:00');
    await setState('tours', { seen: ['dashboard', 'import'] }, '2026-12-10 12:00:00');
    await setState('getting_started', { hidden: true }, '2026-12-10 12:00:00');
    await setState('look', { theme: 'patina' }, '2026-12-10 12:00:00');
    await setState('badges', { view: 'special' }, '2026-12-10 12:00:00');
    const before = await stateRows();

    await restore(file);

    // Byte for byte, with their times: nothing was written.
    expect(await stateRows()).toEqual(before);
  });

  it('leaves a row it cannot read as it is', async () => {
    await setState('onboarding', FINISHED);
    const file = await backup();
    await setState('onboarding', 'written by another build', '2026-12-10 12:00:00');
    const before = await stateRows();

    await restore(file);

    expect(await stateRows()).toEqual(before);
  });

  it('writes nothing for a file with no state, a key it does not know, or a value it cannot read', async () => {
    await setState('tours', { seen: ['import'] });
    const file = await backup();
    const before = await stateRows();

    delete file.userState;
    await restore(file);
    expect(await stateRows()).toEqual(before);

    file.userState = [
      { key: 'theme', value: '"dark"' },
      { key: 'tours', value: '{"seen":5}' },
      { key: 'getting_started', value: 'not json' },
    ];
    await restore(file);
    expect(await stateRows()).toEqual(before);
  });
});
