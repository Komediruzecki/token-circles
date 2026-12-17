/**
 * A change to a bill goes to the profile that owns it, at the level its owner shares it.
 *
 * With several profiles selected, the Bills list and the Dashboard's Upcoming show every selected
 * profile's bills, and the app names the bill's own profile on each change (X-Profile-Id: the
 * bill's `profile_id`, frontend/src/core/apiProfileScope.ts). The Worker checks the person's level
 * on that profile with the household code every write goes through (getProfileId,
 * worker/src/profile.ts): View and edit takes the change, View only and Totals only refuse it in
 * words that say why, and a profile the person no longer reaches is refused too. Nothing ever lands
 * on the person's own profile instead, where a bill of the same name and amount waits.
 *
 * Every name, address and amount here is invented.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PROFILE_GONE_REFUSAL,
  SUMMARY_ONLY_REFUSAL,
  TOTALS_ONLY_WRITE_REFUSAL,
  VIEW_ONLY_REFUSAL,
} from '../../shared/householdAccess';
import { hashPassword } from '../src/auth';

const PASSWORD = 'correct horse battery staple';
const OWNER = { id: 9960, email: 'owner-bills@example.com', profile: 99601 };
const MEMBER = { id: 9961, email: 'member-bills@example.com', profile: 99611 };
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
  opts?: { body?: unknown; profileId?: number }
) {
  const headers: Record<string, string> = { Cookie: cookie };
  if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts?.profileId !== undefined) headers['X-Profile-Id'] = String(opts.profileId);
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

interface StoredBill {
  amount: number;
  is_active: number;
  last_paid_date: string | null;
}

async function storedBill(id: number): Promise<StoredBill | null> {
  return env.DB.prepare('SELECT amount, is_active, last_paid_date FROM bills WHERE id = ?')
    .bind(id)
    .first<StoredBill>();
}

async function transactionsOf(profileId: number): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?')
    .bind(profileId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Both bills exactly as seeded, and no payment anywhere. */
async function expectNothingChanged() {
  for (const id of [OWNER_BILL, MEMBER_BILL]) {
    expect(await storedBill(id), `bill ${id}`).toEqual({
      amount: 61.5,
      is_active: 1,
      last_paid_date: null,
    });
  }
  expect(await transactionsOf(OWNER.profile)).toBe(0);
  expect(await transactionsOf(MEMBER.profile)).toBe(0);
}

/** Every change the app makes to a bill, sent by the member as the bill's own profile. */
function everyChange(h: Household) {
  const as = { profileId: OWNER.profile };
  return [
    req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, { ...as, body: { amount: 70 } }),
    req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, { ...as, body: { is_active: 0 } }),
    req(h.memberCookie, 'POST', `/api/bills/${OWNER_BILL}/mark-paid`, { ...as, body: {} }),
    req(h.memberCookie, 'POST', `/api/bills/${OWNER_BILL}/mark-unpaid`, { ...as, body: {} }),
    req(h.memberCookie, 'DELETE', `/api/bills/${OWNER_BILL}`, as),
  ];
}

beforeEach(async () => {
  for (const t of [
    'household_invites',
    'household_members',
    'transaction_tags',
    'transactions',
    'bills',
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
});

describe('a bill of a profile shared as View and edit', () => {
  it("takes the member's every change in its own profile, and leaves the member's twin alone", async () => {
    const h = await household();
    await share(h, 'household_shared');
    const as = { profileId: OWNER.profile };

    const read = await req(h.memberCookie, 'GET', `/api/bills/${OWNER_BILL}`, as);
    expect(read.status).toBe(200);

    const edit = await req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, {
      ...as,
      body: { amount: 70 },
    });
    expect(edit.status, await edit.clone().text()).toBe(200);
    expect((await storedBill(OWNER_BILL))?.amount).toBe(70);
    expect((await storedBill(MEMBER_BILL))?.amount).toBe(61.5);

    const paid = await req(h.memberCookie, 'POST', `/api/bills/${OWNER_BILL}/mark-paid`, {
      ...as,
      body: {},
    });
    expect(paid.status, await paid.clone().text()).toBe(200);
    expect(await transactionsOf(OWNER.profile)).toBe(1);
    expect(await transactionsOf(MEMBER.profile)).toBe(0);
    const balances = await env.DB.prepare(
      'SELECT id, balance FROM accounts WHERE id IN (?, ?) ORDER BY id'
    )
      .bind(OWNER_ACCOUNT, MEMBER_ACCOUNT)
      .all<{ id: number; balance: number }>();
    expect(balances.results).toEqual([
      { id: OWNER_ACCOUNT, balance: 930 },
      { id: MEMBER_ACCOUNT, balance: 500 },
    ]);
    expect((await storedBill(MEMBER_BILL))?.last_paid_date).toBeNull();

    const undone = await req(h.memberCookie, 'POST', `/api/bills/${OWNER_BILL}/mark-unpaid`, {
      ...as,
      body: {},
    });
    expect(undone.status, await undone.clone().text()).toBe(200);
    expect(await transactionsOf(OWNER.profile)).toBe(0);

    const removed = await req(h.memberCookie, 'DELETE', `/api/bills/${OWNER_BILL}`, as);
    expect(removed.status).toBe(200);
    expect(await storedBill(OWNER_BILL)).toBeNull();
    expect(await storedBill(MEMBER_BILL)).toEqual({
      amount: 61.5,
      is_active: 1,
      last_paid_date: null,
    });
  });

  it("still finds no bill when the change names the member's own profile", async () => {
    const h = await household();
    await share(h, 'household_shared');
    const sentAsOwn = await req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, {
      profileId: MEMBER.profile,
      body: { amount: 70 },
    });
    expect(sentAsOwn.status).toBe(404);
    expect(await errorOf(sentAsOwn)).toBe('Bill not found');
    await expectNothingChanged();
  });
});

describe('a bill of a profile the member may not change', () => {
  it.each([
    ['household_view', VIEW_ONLY_REFUSAL],
    ['household_summary', TOTALS_ONLY_WRITE_REFUSAL],
    ['private', PROFILE_GONE_REFUSAL],
  ] as const)('%s: every change is refused in words that say why', async (level, words) => {
    const h = await household();
    await share(h, level);
    for (const res of await Promise.all(everyChange(h))) {
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe(words);
    }
    await expectNothingChanged();
  });

  it('shows a View only bill to the editor, and keeps a Totals only one to its totals', async () => {
    const h = await household();
    await share(h, 'household_view');
    const asOwner = { profileId: OWNER.profile };
    expect((await req(h.memberCookie, 'GET', `/api/bills/${OWNER_BILL}`, asOwner)).status).toBe(
      200
    );
    await share(h, 'household_summary');
    const totals = await req(h.memberCookie, 'GET', `/api/bills/${OWNER_BILL}`, asOwner);
    expect(totals.status).toBe(403);
    expect(await errorOf(totals)).toBe(SUMMARY_ONLY_REFUSAL);
  });
});

describe('while the editor is open', () => {
  it.each([
    ['household_view', VIEW_ONLY_REFUSAL],
    ['household_summary', TOTALS_ONLY_WRITE_REFUSAL],
    ['private', PROFILE_GONE_REFUSAL],
  ] as const)(
    'a share narrowed to %s refuses the save that was opened under View and edit',
    async (level, words) => {
      const h = await household();
      await share(h, 'household_shared');
      const opened = await req(h.memberCookie, 'GET', `/api/bills/${OWNER_BILL}`, {
        profileId: OWNER.profile,
      });
      expect(opened.status).toBe(200);

      await share(h, level);
      const save = await req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, {
        profileId: OWNER.profile,
        body: { amount: 70 },
      });
      expect(save.status).toBe(403);
      expect(await errorOf(save)).toBe(words);
      await expectNothingChanged();
    }
  );

  it('removing the member from the household refuses the save', async () => {
    const h = await household();
    await share(h, 'household_shared');
    const removed = await req(
      h.ownerCookie,
      'DELETE',
      `/api/households/${h.householdId}/members/${MEMBER.id}`
    );
    expect(removed.status, await removed.clone().text()).toBe(200);
    const save = await req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, {
      profileId: OWNER.profile,
      body: { amount: 70 },
    });
    expect(save.status).toBe(403);
    expect(await errorOf(save)).toBe(PROFILE_GONE_REFUSAL);
    await expectNothingChanged();
  });

  it("deleting the owner's profile refuses the save, and nothing lands on the member's", async () => {
    const h = await household();
    await share(h, 'household_shared');
    // A second profile, so the owner may delete the shared one.
    const spare = await req(h.ownerCookie, 'POST', '/api/profiles', { body: { name: 'Spare' } });
    expect(spare.status, await spare.clone().text()).toBe(201);
    const deleted = await req(h.ownerCookie, 'DELETE', `/api/profiles/${OWNER.profile}`);
    expect(deleted.status, await deleted.clone().text()).toBe(200);

    for (const res of await Promise.all(everyChange(h))) {
      expect(res.status).toBe(403);
      expect(await errorOf(res)).toBe(PROFILE_GONE_REFUSAL);
    }
    expect(await storedBill(MEMBER_BILL)).toEqual({
      amount: 61.5,
      is_active: 1,
      last_paid_date: null,
    });
    expect(await transactionsOf(MEMBER.profile)).toBe(0);
  });

  it('a bill deleted meanwhile is not found, and its twin is left alone', async () => {
    const h = await household();
    await share(h, 'household_shared');
    const gone = await req(h.ownerCookie, 'DELETE', `/api/bills/${OWNER_BILL}`, {
      profileId: OWNER.profile,
    });
    expect(gone.status).toBe(200);
    const as = { profileId: OWNER.profile };
    for (const res of [
      await req(h.memberCookie, 'PUT', `/api/bills/${OWNER_BILL}`, { ...as, body: { amount: 70 } }),
      await req(h.memberCookie, 'POST', `/api/bills/${OWNER_BILL}/mark-paid`, { ...as, body: {} }),
      await req(h.memberCookie, 'DELETE', `/api/bills/${OWNER_BILL}`, as),
    ]) {
      expect(res.status).toBe(404);
      expect(await errorOf(res)).toBe('Bill not found');
    }
    expect(await storedBill(MEMBER_BILL)).toEqual({
      amount: 61.5,
      is_active: 1,
      last_paid_date: null,
    });
    expect(await transactionsOf(MEMBER.profile)).toBe(0);
  });
});
