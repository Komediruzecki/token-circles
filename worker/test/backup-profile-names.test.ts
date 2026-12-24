/**
 * Profile names are unique without regard to case, and this Worker took names that differ only
 * in case before the rule. A backup must restore: the later of two such names comes back as
 * "Name (2)", as it does in local-first (shared/profileSchema.ts).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { sessionCookie } from './helpers/session';

const USER_ID = 6540;
const CURRENT = 65400;
let cookie = '';

beforeEach(async () => {
  for (const t of ['settings', 'accounts', 'rate_limits', 'api_tokens', 'profiles']) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'profile-names-backup@example.com', 'password', 1, 'advanced')"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Current')").bind(
      CURRENT,
      USER_ID
    ),
  ]);
  cookie = (await sessionCookie(USER_ID, 'password', env)).split(';')[0];
});

function restore(profiles: { id: number; name: string }[]): Promise<Response> {
  return SELF.fetch('https://example.com/api/import', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(CURRENT),
    },
    body: JSON.stringify({
      version: '3.0.0',
      profiles: profiles.map((p) => ({ ...p, created_at: '2026-01-01' })),
      accounts: [{ id: 5, profile_id: 2, name: 'Joint', type: 'checking', currency: 'EUR' }],
    }),
  });
}

describe('profile names that differ only in case', () => {
  it('restore, the later one as "Name (2)", with its own data', async () => {
    const res = await restore([
      { id: 1, name: 'Me' },
      { id: 2, name: 'ME' },
      { id: 3, name: 'Me (2)' },
    ]);
    expect(res.status).toBe(200);
    const { results } = await env.DB.prepare(
      'SELECT id, name FROM profiles WHERE user_id = ? ORDER BY id'
    )
      .bind(USER_ID)
      .all<{ id: number; name: string }>();
    expect(results.map((p) => p.name)).toEqual(['Me', 'ME (3)', 'Me (2)']);
    const account = await env.DB.prepare(
      "SELECT profile_id FROM accounts WHERE name = 'Joint'"
    ).first<{ profile_id: number }>();
    expect(account?.profile_id).toBe(results[1]!.id);
  });

  it('still refuse a profile with no name', async () => {
    const res = await restore([
      { id: 1, name: 'Me' },
      { id: 2, name: ' ' },
    ]);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'profiles[1].name is required' });
  });
});

describe('an API token over a restore', () => {
  // Every profile gets a new id, so a token's default named a profile that no longer was.
  it('follows its profile by name, and one whose profile the file lacks keeps none', async () => {
    const GONE = CURRENT + 1;
    await env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Old flat')")
      .bind(GONE, USER_ID)
      .run();
    const mint = async (name: string, defaultProfileId: number | null) =>
      mintApiToken(env.DB, USER_ID, { name, scopes: ['read'], defaultProfileId });
    await mint('follows', CURRENT);
    await mint('left behind', GONE);
    await mint('no default', null);

    const res = await restore([
      { id: 1, name: 'First' },
      { id: 2, name: ' current ' },
    ]);
    expect(res.status).toBe(200);
    const now = await env.DB.prepare(
      "SELECT id FROM profiles WHERE user_id = ? AND name = 'current'"
    )
      .bind(USER_ID)
      .first<{ id: number }>();
    expect(now?.id).not.toBe(CURRENT);
    const { results } = await env.DB.prepare(
      'SELECT name, default_profile_id FROM api_tokens WHERE user_id = ? ORDER BY name'
    )
      .bind(USER_ID)
      .all<{ name: string; default_profile_id: number | null }>();
    expect(results).toEqual([
      { name: 'follows', default_profile_id: now?.id },
      { name: 'left behind', default_profile_id: GONE },
      { name: 'no default', default_profile_id: null },
    ]);
  });

  // The Worker took both names before they were unique without regard to case. The token on the
  // second one was moved to the first, and wrote there.
  it('stays with its own profile when two names differ only in case, however often', async () => {
    await env.DB.prepare('DELETE FROM profiles WHERE user_id = ?').bind(USER_ID).run();
    const add = (id: number, name: string) =>
      env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)')
        .bind(id, USER_ID, name)
        .run();
    await add(CURRENT, 'Home');
    await add(CURRENT + 1, 'home');
    await mintApiToken(env.DB, USER_ID, {
      name: 'second',
      scopes: ['read'],
      defaultProfileId: CURRENT + 1,
    });
    const actsOn = async () =>
      (
        await env.DB.prepare(
          "SELECT p.name FROM api_tokens t JOIN profiles p ON p.id = t.default_profile_id WHERE t.user_id = ? AND t.name = 'second'"
        )
          .bind(USER_ID)
          .first<{ name: string }>()
      )?.name;
    const file = [
      { id: 1, name: 'Home' },
      { id: 2, name: 'home' },
    ];

    expect((await restore(file)).status).toBe(200);
    expect(await actsOn()).toBe('home (2)');
    // The same file once more, now over the names the first restore gave.
    expect((await restore(file)).status).toBe(200);
    expect(await actsOn()).toBe('home (2)');
    // A file without it leaves the token on nothing.
    const without = [
      { id: 1, name: 'Home' },
      { id: 2, name: 'Lake house' },
    ];
    expect((await restore(without)).status).toBe(200);
    expect(await actsOn()).toBeUndefined();
  });
});
