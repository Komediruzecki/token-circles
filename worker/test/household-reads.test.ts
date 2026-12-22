/**
 * With several profiles selected, the reads a household view makes hold each one's rows, at the
 * level each is shared at, as local-first's do: the Bills list, Upcoming and the calendar, the
 * accounts, the loans and the budget alerts. Each read the active profile's alone on the Worker,
 * so signed in, a household's Bills page, calendar, Loans and Net worth's panel showed one profile.
 *
 * - A profile shared View only shows its rows, and reading its bills runs no matcher there: nothing
 *   is written to a profile the reader may not change, as the household reads already do.
 * - A profile shared Totals only shows none; its budgets count in the alerts' totals alone, as a
 *   Totals only profile's alerts always have.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9960, email: 'owner-reads@example.com', profile: 99601 };
const MEMBER = { id: 9961, email: 'member-reads@example.com', profile: 99611 };
const OWNER_ACCOUNT = 99681;
const MEMBER_ACCOUNT = 99682;
/** One bill in each profile, of one name and amount: the household view shows both. */
const OWNER_BILL = 99691;
const MEMBER_BILL = 99692;

type Level = 'private' | 'household_summary' | 'household_view' | 'household_shared';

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

const errorOf = async (res: Response) => ((await res.json()) as { error?: string }).error;

interface Household {
  ownerCookie: string;
  memberCookie: string;
  householdId: number;
}

/** The owner's household with the member in it. */
async function household(): Promise<Household> {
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
  expect(invite.status).toBe(201);
  const inviteId = ((await invite.json()) as { id: number }).id;
  expect(
    (await req(memberCookie, 'POST', `/api/households/invites/${inviteId}/accept`)).status
  ).toBe(200);
  return { ownerCookie, memberCookie, householdId };
}

/** The owner picks `level` for their profile, as the picker in Settings does. */
async function share(h: Household, level: Level) {
  const res = await req(h.ownerCookie, 'PUT', `/api/profiles/${OWNER.profile}/visibility`, {
    body: { visibility: level, household_id: level === 'private' ? null : h.householdId },
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

/** The member's household read: their own profile active, the owner's selected too. */
const BOTH = { profileId: MEMBER.profile, profileIds: [MEMBER.profile, OWNER.profile] };

async function json<T>(res: Response): Promise<T> {
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as T;
}

type Row = { id: number };
interface Calendar {
  days: Record<string, Row[]>;
  summary: { billCount: number };
}

async function reads(h: Household) {
  const list = await json<Row[]>(await req(h.memberCookie, 'GET', '/api/bills', BOTH));
  const upcoming = await json<Row[]>(await req(h.memberCookie, 'GET', '/api/bills/upcoming', BOTH));
  const calendar = await json<Calendar>(
    await req(h.memberCookie, 'GET', '/api/bills/calendar?year=2026&month=12', BOTH)
  );
  return {
    list: list.map((b) => b.id),
    upcoming: upcoming.map((b) => b.id).sort(),
    calendar: (calendar.days['20'] ?? []).map((b) => b.id),
    count: calendar.summary.billCount,
  };
}

async function paymentsOf(profileId: number): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM bill_payments WHERE profile_id = ?')
    .bind(profileId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'bill_payments',
    'transactions',
    'bills',
    'loans',
    'budgets',
    'categories',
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
  const bill = (id: number, profile: number, account: number) =>
    env.DB.prepare(
      "INSERT INTO bills (id, profile_id, name, amount, frequency, due_date, account_id, type) VALUES (?, ?, 'Sample Water', 61.5, 'monthly', '2026-12-20', ?, 'bill')"
    ).bind(id, profile, account);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (?, ?, 'Sample Current', 'checking', 1000, 'EUR')"
    ).bind(OWNER_ACCOUNT, OWNER.profile),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (?, ?, 'Sample Purse', 'checking', 500, 'EUR')"
    ).bind(MEMBER_ACCOUNT, MEMBER.profile),
    bill(OWNER_BILL, OWNER.profile, OWNER_ACCOUNT),
    bill(MEMBER_BILL, MEMBER.profile, MEMBER_ACCOUNT),
  ]);
  // The owner's charge that pays the owner's bill: a matcher run on the owner's profile would
  // link it.
  await env.DB.prepare(
    "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, account_id, beneficiary) VALUES (?, 'Sample Water', 61.5, 61.5, 'EUR', 'expense', '2026-12-20', ?, 'Sample Water')"
  )
    .bind(OWNER.profile, OWNER_ACCOUNT)
    .run();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the household's bill reads", () => {
  it("hold a View only profile's bills, in the order local-first lists them, and write nothing to it", async () => {
    const h = await household();
    await share(h, 'household_view');
    expect(await reads(h)).toEqual({
      list: [MEMBER_BILL, OWNER_BILL],
      upcoming: [OWNER_BILL, MEMBER_BILL].sort(),
      calendar: [MEMBER_BILL, OWNER_BILL],
      count: 2,
    });
    expect(await paymentsOf(OWNER.profile)).toBe(0);
    // The charge does pay it: the owner's own read links it.
    await json(await req(h.ownerCookie, 'GET', '/api/bills', { profileId: OWNER.profile }));
    expect(await paymentsOf(OWNER.profile)).toBe(1);
  });

  it("hold none of a Totals only profile's bills", async () => {
    const h = await household();
    await share(h, 'household_summary');
    expect(await reads(h)).toEqual({
      list: [MEMBER_BILL],
      upcoming: [MEMBER_BILL],
      calendar: [MEMBER_BILL],
      count: 1,
    });
  });

  it('read the active profile alone when no other is selected', async () => {
    const h = await household();
    await share(h, 'household_view');
    const own = { profileId: MEMBER.profile };
    const list = await json<Row[]>(await req(h.memberCookie, 'GET', '/api/bills', own));
    expect(list.map((b) => b.id)).toEqual([MEMBER_BILL]);
  });
});

/** A loan, a budget and its spending in each profile, for the other household reads. */
async function seedTheRest() {
  const stmts = [];
  for (const [profile, category, name, spent, loan] of [
    [OWNER.profile, 99671, 'Sample Fuel', 95, 99661],
    [MEMBER.profile, 99672, 'Sample Fun', 90, 99662],
  ] as const) {
    stmts.push(
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, ?, 'expense', '#336699')"
      ).bind(category, profile, name),
      env.DB.prepare(
        "INSERT INTO budgets (profile_id, category_id, amount, period, start_date) VALUES (?, ?, 100, 'monthly', '2026-12-01')"
      ).bind(profile, category),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, amount_local, currency, type, date, category_id) VALUES (?, 'Sample spend', ?, ?, 'EUR', 'expense', '2026-12-05', ?)"
      ).bind(profile, spent, spent, category),
      env.DB.prepare(
        "INSERT INTO loans (id, profile_id, name, principal, interest_rate, start_date, term_months, created_at) VALUES (?, ?, ?, 9000, 3, '2026-01-15', 36, ?)"
      ).bind(
        loan,
        profile,
        `${name} loan`,
        profile === OWNER.profile ? '2026-02-01 10:00:00' : '2026-03-01 10:00:00'
      )
    );
  }
  await env.DB.batch(stmts);
}

async function otherReads(h: Household) {
  type Alerts = {
    alerts: Array<{ categoryName: string }>;
    totals?: { budget: number; spent: number };
  };
  const accounts = await json<Row[]>(await req(h.memberCookie, 'GET', '/api/accounts', BOTH));
  const loans = await json<Row[]>(await req(h.memberCookie, 'GET', '/api/loans', BOTH));
  const alerts = await json<Alerts>(
    await req(h.memberCookie, 'GET', '/api/budgets/alerts?threshold=80&year=2026&month=12', BOTH)
  );
  return {
    accounts: accounts.map((a) => a.id),
    loans: loans.map((l) => l.id),
    alerts: alerts.alerts.map((a) => a.categoryName),
    totals: alerts.totals ?? null,
  };
}

describe("the household's other reads: accounts, loans and budget alerts", () => {
  it("hold a View only profile's rows", async () => {
    await seedTheRest();
    const h = await household();
    await share(h, 'household_view');
    expect(await otherReads(h)).toEqual({
      accounts: [MEMBER_ACCOUNT, OWNER_ACCOUNT],
      loans: [99662, 99661],
      alerts: ['Sample Fuel', 'Sample Fun'],
      totals: null,
    });
  });

  it("hold none of a Totals only profile's rows, and count its budgets in the totals alone", async () => {
    await seedTheRest();
    const h = await household();
    await share(h, 'household_summary');
    expect(await otherReads(h)).toEqual({
      accounts: [MEMBER_ACCOUNT],
      loans: [99662],
      alerts: ['Sample Fun'],
      totals: { budget: 100, spent: 95 },
    });
  });
});
