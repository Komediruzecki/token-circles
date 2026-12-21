/**
 * The Dashboard's months on a pinned clock (shared/contract/scenarios/dashboardMonths.ts), against
 * the Worker and a real D1. Local-first runs the same cases in
 * frontend/src/core/storage/__tests__/dashboardMonths.*.test.ts.
 *
 * Only Date is faked, and the session is issued after the clock is set, so the cookie is valid at
 * the pinned instant. The person's zone goes in X-Time-Zone, as the app sends it.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionCookie } from './helpers/session';
import { DASHBOARD_MONTH_CASES } from '../../shared/contract/scenarios/dashboardMonths';
import type { ContractApi, Expect, Method, Reply } from '../../shared/contract/types';

const USER = 86;
const PROFILE = 860;

beforeEach(async () => {
  for (const table of ['transactions', 'bills', 'budgets', 'accounts', 'categories']) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE).run();
  }
  await env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE).run();
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER).run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'dashboard-months@example.com', 'password', 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

function apiAt(cookie: string, zone: string): ContractApi {
  const send = async (method: Method, path: string, body?: unknown): Promise<Reply> => {
    const res = await SELF.fetch(`https://example.com${path}`, {
      method,
      headers: {
        Cookie: cookie,
        'X-Profile-Id': String(PROFILE),
        'X-Time-Zone': zone,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as unknown) : null,
      type: res.headers.get('Content-Type') ?? '',
    };
  };
  const unused = (): never => {
    throw new Error('not used by these cases');
  };
  return {
    runtime: 'worker',
    profile: PROFILE,
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    delete: (path) => send('DELETE', path),
    get other(): ContractApi {
      return unused();
    },
    as: unused,
    get unscoped(): ContractApi {
      return unused();
    },
    get household(): ContractApi {
      return unused();
    },
    rowOf: unused,
    stored: unused,
  };
}

describe('the Dashboard on a pinned day, on the Worker', () => {
  for (const c of DASHBOARD_MONTH_CASES) {
    it(`${c.name} (${c.zone}, ${c.now})`, async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(c.now));
      const cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
      expect.hasAssertions();
      await c.run(apiAt(cookie, c.zone), expect as unknown as Expect);
    });
  }
});
