/**
 * Net worth across a household (shared/netWorth.ts): a profile shared Totals only is in the sums,
 * its property and its loans included, and never in the rows. Its loans are not named among the
 * ones waiting for an answer either: the member cannot answer them.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9970, email: 'owner-worth@example.com', profile: 99701 };
const MEMBER = { id: 9971, email: 'member-worth@example.com', profile: 99711 };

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
  opts?: { body?: unknown; profileIds?: number[] }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileIds) headers['X-Profile-Ids'] = JSON.stringify(opts.profileIds);
  return SELF.fetch(`https://api.example.com${path}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'loans',
    'account_anchors',
    'accounts',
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
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (99781, ?, 'Sample Current', 'giro', 1000, 'EUR')"
    ).bind(MEMBER.profile),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (99782, ?, 'Sample Savings', 'savings', 4000, 'EUR')"
    ).bind(OWNER.profile),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency, starting_date) VALUES (99783, ?, 'Sample Cottage', 'property', 90000, 'EUR', '2020-01-01')"
    ).bind(OWNER.profile),
    // Paid out in 2020, first payment in 2090: it owes its whole principal on any day.
    env.DB.prepare(
      "INSERT INTO loans (id, profile_id, name, principal, interest_rate, start_date, term_months, payout_date, in_net_worth, property_account_id) VALUES (99791, ?, 'Sample cottage loan', 60000, 0, '2090-01-01', 12, '2020-01-01', 1, 99783)"
    ).bind(OWNER.profile),
    env.DB.prepare(
      "INSERT INTO loans (id, profile_id, name, principal, interest_rate, start_date, term_months, payout_date, in_net_worth) VALUES (99792, ?, 'Sample old loan', 500, 0, '2090-01-01', 12, '2020-01-01', NULL)"
    ).bind(OWNER.profile),
  ]);
});

describe('net worth with a Totals only profile', () => {
  it('sums its property and loans, and shows none of its rows', async () => {
    const ownerCookie = await signIn(OWNER.email);
    const memberCookie = await signIn(MEMBER.email);
    const created = await req(ownerCookie, 'POST', '/api/households', {
      body: { name: 'Alder Sample House' },
    });
    expect(created.status).toBe(201);
    const householdId = ((await created.json()) as { id: number }).id;
    const invite = await req(ownerCookie, 'POST', `/api/households/${householdId}/invites`, {
      body: { email: MEMBER.email, role: 'member' },
    });
    const inviteId = ((await invite.json()) as { id: number }).id;
    expect(
      (await req(memberCookie, 'POST', `/api/households/invites/${inviteId}/accept`)).status
    ).toBe(200);
    const shared = await req(ownerCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
      body: { visibility: 'household_summary', household_id: householdId },
    });
    expect(shared.status).toBe(200);

    const both = [MEMBER.profile, OWNER.profile];
    const dash = (await (
      await req(memberCookie, 'GET', '/api/dashboard', { profileIds: both })
    ).json()) as Record<string, any>;
    // 1,000 + 4,000 + 90,000 - 60,000.
    expect(dash.balance).toBe(35000);
    expect(dash.netWorth).toEqual({
      money: 5000,
      property: 90000,
      loans: 60000,
      leftOut: 500,
      // The owner's loan waits for the owner's answer, not the member's.
      unanswered: [],
    });

    const worth = (await (
      await req(memberCookie, 'GET', '/api/dashboard/net-worth', { profileIds: both })
    ).json()) as Record<string, any>;
    expect(worth).toMatchObject({ totalNetWorth: 35000, money: 5000, property: 90000 });
    expect(worth.accounts.map((a: { id: number }) => a.id)).toEqual([99781]);
    expect(worth.propertyLines).toEqual([]);
    expect(worth.loanLines).toEqual([]);
  });
});

describe('the parts of net worth alone (parts=1)', () => {
  it("answer the full read's figures and read no transaction", async () => {
    const cookie = await signIn(OWNER.email);
    const full = (await (await req(cookie, 'GET', '/api/dashboard/net-worth')).json()) as Record<
      string,
      any
    >;
    const prepare = vi.spyOn(env.DB, 'prepare');
    const parts = (await (
      await req(cookie, 'GET', '/api/dashboard/net-worth?parts=1')
    ).json()) as Record<string, any>;
    const sql = prepare.mock.calls.map(([text]) => String(text));
    prepare.mockRestore();
    expect(sql.length).toBeGreaterThan(0);
    expect(sql.filter((text) => /\btransactions\b/.test(text))).toEqual([]);
    expect(parts).toMatchObject({
      totalNetWorth: full.totalNetWorth,
      money: full.money,
      property: full.property,
      loans: full.loans,
      leftOut: full.leftOut,
      timeline: [],
    });
    expect(parts.loanLines).toEqual(full.loanLines);
    expect(parts.propertyLines).toEqual(full.propertyLines);
  });
});
