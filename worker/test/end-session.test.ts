/**
 * POST /api/auth/end-session (routes/auth.ts): a sign-out the Worker did not hear ends its session by
 * id, with no cookie. The app writes the signed-out session's id down before it sends anything, and
 * sends this until it lands (frontend core/pendingSignOut.ts); the browser may hold a newer session
 * by then, so this ends only the session it names and never sends Set-Cookie. The id is the
 * capability: an unknown one is answered ok all the same, and the route is rate limited.
 *
 * And the session's id reaches the app: /api/auth/me and a password sign-in answer `session_id`.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { sessionCookie } from './helpers/session';

const USER = 9881;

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

describe('POST /api/auth/end-session', () => {
  it('ends only the session it names, and sends no Set-Cookie', async () => {
    const first = cookieOf(await sessionCookie(USER, 'password', env));
    const firstId = (await sessionIds())[0];
    const second = cookieOf(await sessionCookie(USER, 'password', env));
    const secondId = (await sessionIds()).find((id) => id !== firstId);

    const answer = await endSession({ session_id: firstId });

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true });
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect(await sessionIds()).toEqual([secondId]);
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });

  it('answers ok for an id that names no session', async () => {
    const answer = await endSession({ session_id: '00000000-0000-4000-8000-000000000000' });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: true });
  });

  it('refuses a body that names no session id', async () => {
    expect((await endSession({})).status).toBe(400);
    expect((await endSession({ session_id: 'not-an-id; DROP TABLE' })).status).toBe(400);
  });

  it('is rate limited by address', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) {
      last = (await endSession({ session_id: '00000000-0000-4000-8000-000000000000' })).status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});

describe('the session id, answered', () => {
  it('by /api/auth/me, as the token carries it', async () => {
    const cookie = cookieOf(await sessionCookie(USER, 'password', env));
    const body = (await (await me(cookie)).json()) as { session_id?: string };
    expect(body.session_id).toBe((await sessionIds())[0]);
  });
});
