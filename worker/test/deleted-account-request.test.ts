/**
 * An account deleted while one of its requests is still running: the request finds no profile, and
 * must not make one. It used to try, and the insert broke on the account that was gone
 * ("FOREIGN KEY constraint failed"): a 500, and a line in error_logs, for a person who had just
 * deleted their account.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureProfile } from '../src/profile';
import type { Context } from 'hono';
import type { AppEnv } from '../src/index';

const USER = 8931;

/** What a request of `userId` hands on: enough of one for the profile to be looked up. */
const requestOf = (userId: number) => ({ env, get: () => userId }) as unknown as Context<AppEnv>;

const profiles = async () =>
  (
    await env.DB.prepare('SELECT id, name FROM profiles WHERE user_id = ?')
      .bind(USER)
      .all<{ id: number; name: string }>()
  ).results;

const clear = () =>
  env.DB.batch([
    env.DB.prepare(
      'DELETE FROM categories WHERE profile_id IN (SELECT id FROM profiles WHERE user_id = ?)'
    ).bind(USER),
    env.DB.prepare('DELETE FROM profiles WHERE user_id = ?').bind(USER),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);

describe('a request of an account with no profile', () => {
  beforeEach(clear);
  afterEach(clear);

  it('is refused as signed out when the account is gone', async () => {
    await expect(ensureProfile(requestOf(USER))).rejects.toMatchObject({
      statusCode: 401,
      message: 'Unauthorized',
    });
    expect(await profiles()).toEqual([]);
  });

  it('gets one first profile when the account is there, however many ask at once', async () => {
    await env.DB.prepare("INSERT INTO users (id, email) VALUES (?, 'no-profile@example.test')")
      .bind(USER)
      .run();
    const ids = await Promise.all([1, 2, 3].map(() => ensureProfile(requestOf(USER))));
    const [only, ...others] = await profiles();
    expect(others).toEqual([]);
    expect(only.name).toBe('Personal Profile');
    expect(new Set(ids)).toEqual(new Set([only.id]));
  });
});
