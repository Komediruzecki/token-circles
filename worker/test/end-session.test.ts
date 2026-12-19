/**
 * POST /api/auth/end-session (routes/auth.ts): a sign-out the Worker did not hear ends its session by
 * the session's end key, with no cookie. The app writes the signed-out session's id and end key down
 * before it sends anything, and sends this until it lands (frontend core/pendingSignOut.ts); the
 * browser may hold a newer session by then, so this ends only the session the key belongs to and
 * never sends Set-Cookie. The key is the capability (migration 0062): answered only to its own
 * session, never listed, unlike the id, which the devices list names to every session of the
 * account. An unknown key is answered ok all the same, and the route is rate limited.
 *
 * And both reach the app: /api/auth/me and a password sign-in answer `session_id` and `end_key`.
 *
 * Every value here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { sessionCookie } from './helpers/session';

const USER = 9881;
const UNKNOWN_KEY = 'a'.repeat(64);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(USER),
    env.DB.prepare('DELETE FROM rate_limits WHERE bucket LIKE ?').bind('end-session:%'),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
  await env.DB.prepare(
    "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'end-session@example.com', 'password', 1)"
  )
    .bind(USER)
    .run();
});

const cookieOf = (setCookie: string) => setCookie.split(';')[0];

async function sessionIds(): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT id FROM auth_sessions WHERE user_id = ? ORDER BY created_at, id'
  )
    .bind(USER)
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

function endSession(body: unknown): Promise<Response> {
  return SELF.fetch('https://example.com/api/auth/end-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
    body: JSON.stringify(body),
  });
}

function me(cookie: string): Promise<Response> {
  return SELF.fetch('https://example.com/api/auth/me', { headers: { Cookie: cookie } });
}

/** What /api/auth/me answers this session about itself. */
async function own(cookie: string): Promise<{ session_id?: string; end_key?: string }> {
  return (await (await me(cookie)).json()) as { session_id?: string; end_key?: string };
}

describe('POST /api/auth/end-session', () => {
  it('ends only the session its key belongs to, and sends no Set-Cookie', async () => {
    const first = cookieOf(await sessionCookie(USER, 'password', env));
    const second = cookieOf(await sessionCookie(USER, 'password', env));
    const firstKey = (await own(first)).end_key;
    const secondId = (await own(second)).session_id;

    const answer = await endSession({ end_key: firstKey });

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true });
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect(await sessionIds()).toEqual([secondId]);
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });

  it('ends nothing with a session id, which the devices list names to every session', async () => {
    const laptop = cookieOf(await sessionCookie(USER, 'password', env));
    const phone = cookieOf(await sessionCookie(USER, 'password', env));
    const listed = (await (
      await SELF.fetch('https://example.com/api/auth/sessions', { headers: { Cookie: laptop } })
    ).json()) as { sessions: Array<Record<string, unknown>> };
    const phoneRow = listed.sessions.find((row) => row.current !== true);

    // The list names ids, never a key.
    expect(phoneRow?.id).toEqual(expect.any(String));
    expect(listed.sessions.every((row) => !('end_key' in row))).toBe(true);

    expect((await endSession({ session_id: phoneRow?.id })).status).toBe(400);
    expect((await endSession({ end_key: phoneRow?.id })).status).toBe(400);
    expect((await me(phone)).status).toBe(200);
  });

  it('answers ok for a key that belongs to no session', async () => {
    const answer = await endSession({ end_key: UNKNOWN_KEY });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true });
  });

  it('refuses a body that holds no end key', async () => {
    expect((await endSession({})).status).toBe(400);
    expect((await endSession({ end_key: 'not-a-key; DROP TABLE' })).status).toBe(400);
  });

  it('is rate limited by address', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) {
      last = (await endSession({ end_key: UNKNOWN_KEY })).status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});

describe('the session id and end key, answered to their own session', () => {
  it('by /api/auth/me, as the token carries the session', async () => {
    const cookie = cookieOf(await sessionCookie(USER, 'password', env));
    const body = await own(cookie);
    expect(body.session_id).toBe((await sessionIds())[0]);
    expect(body.end_key).toMatch(/^[0-9a-f]{64}$/);
    // The same key at every ask.
    expect((await own(cookie)).end_key).toBe(body.end_key);
  });

  it('gives a session from before migration 0062 its key at its next /api/auth/me', async () => {
    const cookie = cookieOf(await sessionCookie(USER, 'password', env));
    await env.DB.prepare('UPDATE auth_sessions SET end_key = NULL WHERE user_id = ?')
      .bind(USER)
      .run();

    const body = await own(cookie);
    expect(body.end_key).toMatch(/^[0-9a-f]{64}$/);
    const stored = await env.DB.prepare('SELECT end_key FROM auth_sessions WHERE id = ?')
      .bind(body.session_id)
      .first<{ end_key: string | null }>();
    expect(stored?.end_key).toBe(body.end_key);
    expect((await endSession({ end_key: body.end_key })).status).toBe(200);
    expect((await me(cookie)).status).toBe(401);
  });
});
