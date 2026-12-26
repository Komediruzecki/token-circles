/**
 * What a household member reads of a profile its owner shares as totals only (`household_summary`).
 *
 * The Dashboard of such a profile shows totals and charts. Its budget radar reads
 * /api/budgets/alerts, which refused every summary member with 403, so the radar could only fail.
 * It now answers them the month's totals, budgeted and spent, and no single budget. Single records
 * stay refused, with the code the app knows it by (shared/householdAccess.ts).
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../shared/householdAccess';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9900, email: 'owner-totals@example.com', profile: 99001 };
const MEMBER = { id: 9901, email: 'member-totals@example.com', profile: 99011 };

async function signIn(email: string): Promise<string> {
  const res = await SELF.fetch('https://api.example.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0]!;
}

function req(
  cookie: string,
  method: string,
  path: string,
  opts?: { body?: unknown; profileId?: number; profileIds?: number[] }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileId !== undefined) headers['X-Profile-Id'] = String(opts.profileId);
  if (opts?.profileIds !== undefined) headers['X-Profile-Ids'] = JSON.stringify(opts.profileIds);
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

/** The current month, as the alerts route reads it with no month given. */
function thisMonth(): { start: string; day: string } {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return { start: `${ym}-01`, day: `${ym}-02` };
}

/**
 * The owner's household with the member in it, and the owner's profile shared into it as
 * `visibility`. The owner's profile holds two budgets this month and spending against both.
 */
async function householdSharing(visibility: 'household_summary' | 'household_shared') {
  const ownerCookie = await signIn(OWNER.email);
  const memberCookie = await signIn(MEMBER.email);
  const created = await req(ownerCookie, 'POST', '/api/households', {
    body: { name: 'Elm Sample House' },
  });
  expect(created.status).toBe(201);
  const householdId = ((await created.json()) as { id: number }).id;
  const invite = await req(ownerCookie, 'POST', `/api/households/${householdId}/invites`, {
    body: { email: MEMBER.email, role: 'member' },
  });
  expect(invite.status).toBe(201);
  const inviteId = ((await invite.json()) as { id: number }).id;
  expect(
    (await req(memberCookie, 'POST', `/api/households/invites/${inviteId}/accept`)).status
  ).toBe(200);
  expect(
    (
      await req(ownerCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
        body: { visibility, household_id: householdId },
      })
    ).status
  ).toBe(200);

  const { start, day } = thisMonth();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color) VALUES (9911, ?, 'Sample Groceries', 'expense', '#ef4444')"
    ).bind(OWNER.profile),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color) VALUES (9912, ?, 'Sample Transit', 'expense', '#3b82f6')"
    ).bind(OWNER.profile),
    env.DB.prepare(
      "INSERT INTO budgets (category_id, amount, period, start_date, profile_id) VALUES (9911, 400, 'monthly', ?, ?)"
    ).bind(start, OWNER.profile),
    env.DB.prepare(
      "INSERT INTO budgets (category_id, amount, period, start_date, profile_id) VALUES (9912, 100, 'monthly', ?, ?)"
    ).bind(start, OWNER.profile),
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, date, type, category_id) VALUES (?, 'Sample shop', 380, 380, ?, 'expense', 9911)"
    ).bind(OWNER.profile, day),
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, amount_local, date, type, category_id) VALUES (?, 'Sample ticket', 20, 20, ?, 'expense', 9912)"
    ).bind(OWNER.profile, day),
  ]);
  return { ownerCookie, memberCookie };
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'transactions',
    'budgets',
    'categories',
    'settings',
    'auth_sessions',
    'auth_logs',
    'rate_limits',
    'user_state',
    'profiles',
    'households',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  const hash = await hashPassword(PASSWORD);
  for (const u of [OWNER, MEMBER]) {
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, ?, ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(u.id, u.email, hash)
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (?, ?, ?, 'private')"
    )
      .bind(u.profile, u.id, `Own ${u.id}`)
      .run();
  }
});

describe('the budget figures of a profile shared as totals only', () => {
  it('answers a member the month totals and no single budget', async () => {
    const { memberCookie } = await householdSharing('household_summary');

    for (const threshold of ['0', '80']) {
      const res = await req(memberCookie, 'GET', `/api/budgets/alerts?threshold=${threshold}`, {
        profileId: OWNER.profile,
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        alerts: unknown[];
        totals: { budget: number; spent: number };
      };
      expect(body.alerts).toEqual([]);
      expect(body.totals).toEqual({ budget: 500, spent: 400 });
      expect(JSON.stringify(body)).not.toContain('Sample Groceries');
    }
  });

  it('still answers the owner every alert, with no totals in their place', async () => {
    const { ownerCookie } = await householdSharing('household_summary');
    const res = await req(ownerCookie, 'GET', '/api/budgets/alerts?threshold=80', {
      profileId: OWNER.profile,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      alerts: Array<{ categoryName: string }>;
      totals?: unknown;
    };
    expect(body.alerts.map((a) => a.categoryName)).toEqual(['Sample Groceries']);
    expect(body.totals).toBeUndefined();
  });

  it('answers a member of a fully shared profile every alert', async () => {
    const { memberCookie } = await householdSharing('household_shared');
    const res = await req(memberCookie, 'GET', '/api/budgets/alerts?threshold=80', {
      profileId: OWNER.profile,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      alerts: Array<{ categoryName: string }>;
      totals?: unknown;
    };
    expect(body.alerts.map((a) => a.categoryName)).toEqual(['Sample Groceries']);
    expect(body.totals).toBeUndefined();
  });

  it('refuses a person outside the household as before', async () => {
    await householdSharing('household_summary');
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (9902, 'outsider-totals@example.com', ?, 'password', 1, 1, 'ultimate')"
    )
      .bind(await hashPassword(PASSWORD))
      .run();
    await env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, visibility) VALUES (99021, 9902, 'Own 9902', 'private')"
    ).run();
    const outsider = await signIn('outsider-totals@example.com');
    const res = await req(outsider, 'GET', '/api/budgets/alerts?threshold=0', {
      profileId: OWNER.profile,
    });
    // An id the person cannot read falls back to their own profile, as every read does: never the
    // owner's figures.
    expect(res.status).toBe(200);
    const body = (await res.json()) as { alerts: unknown[]; totals?: unknown };
    expect(body.alerts).toEqual([]);
    expect(body.totals).toBeUndefined();
  });
});

describe('single records of a profile shared as totals only', () => {
  const lists = ['/api/transactions', '/api/budgets', '/api/accounts'];
  it.each([
    [
      'the profile it reads',
      { profileId: OWNER.profile },
      [...lists, '/api/recurring', '/api/portfolio/holdings'],
    ],
    ['the profiles it reads', { profileIds: [OWNER.profile] }, lists],
  ])(
    'stay refused with the code the app knows, where a request names %s',
    async (_, named, paths) => {
      const { memberCookie } = await householdSharing('household_summary');
      for (const path of paths) {
        const res = await req(memberCookie, 'GET', path, named);
        expect(res.status, path).toBe(403);
        expect(await res.json(), path).toEqual({
          error: HOUSEHOLD_ACCESS.summaryOnly,
          code: SUMMARY_ONLY,
        });
      }
    }
  );
});
