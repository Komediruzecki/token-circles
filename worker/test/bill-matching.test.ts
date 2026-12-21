/**
 * Charges pay bills on their own on the Worker (src/billMatching.ts), beyond what the contract
 * scenarios (shared/contract/scenarios/billMatching.ts) send to both runtimes: a household member
 * the owner shares a profile with as View only reads it as it is, with no payment written and no
 * question asked, while View and edit lets the charges pay; two runs at once write each payment
 * once; the bank's charge taking an outside payment's place moves the bill's paid date; and the
 * reminder cron lets the imported charge pay the bill before it decides the bill is
 * due. Invented names, addresses, amounts and dates only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBillPayments, MATCH_CHARGES_SQL } from '../src/billMatching';
import { runScheduledReminders } from '../src/reminders';
import { BILLS_CRON } from '../src/mailHour';
import { sessionCookie } from './helpers/session';

/**
 * The bills run in the 09:00 hour of UTC's clock on 14 November 2026, which a person whose app
 * never sent a zone is on (src/mailHour.ts).
 */
const BILLS_RUN = new Date('2026-11-14T09:10:00Z');

const OWNER = 6071;
const MEMBER = 6072;
const OWNED = 60710;
const MEMBERS_OWN = 60720;
const HOUSEHOLD = 6079;

type Level = 'household_view' | 'household_shared';

const PROFILES = `${OWNED}, ${MEMBERS_OWN}`;
const USERS = `${OWNER}, ${MEMBER}`;

/** This file's rows only: the suite shares one database. */
async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM bill_match_decisions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM settings WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM reminder_dedup WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM reminder_sends WHERE user_id IN (${USERS})`),
    env.DB.prepare(`DELETE FROM household_members WHERE household_id = ${HOUSEHOLD}`),
    env.DB.prepare(`DELETE FROM profiles WHERE id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM households WHERE id = ${HOUSEHOLD}`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${USERS})`),
  ]);
}

let ownerCookie = '';
let memberCookie = '';

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'matching-owner@example.com', 'password', 1, 'advanced'), (?, 'matching-member@example.com', 'password', 1, 'advanced')"
    ).bind(OWNER, MEMBER),
    env.DB.prepare(
      "INSERT INTO households (id, name, created_by) VALUES (?, 'Alder Sample House', ?)"
    ).bind(HOUSEHOLD, OWNER),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'owner'), (?, ?, 'member')"
    ).bind(HOUSEHOLD, OWNER, HOUSEHOLD, MEMBER),
    env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, household_id, visibility) VALUES (?, ?, 'Shared', ?, 'household_view')"
    ).bind(OWNED, OWNER, HOUSEHOLD),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      MEMBERS_OWN,
      MEMBER
    ),
    // Water's charge fits it; Gym's is 15.00 over, so it is asked about.
    env.DB.prepare(
      "INSERT INTO bills (profile_id, name, amount, frequency, due_date, day_of_month, is_active, type) VALUES (?, 'Water', 40, 'monthly', '2026-01-15', 15, 1, 'bill'), (?, 'Gym', 30, 'monthly', '2026-01-15', 15, 1, 'subscription')"
    ).bind(OWNED, OWNED),
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local) VALUES (?, 'CITY WATER 12', 40, 'expense', '2026-11-14', 'EUR', 40), (?, 'GYM 7781', 45, 'expense', '2026-11-13', 'EUR', 45)"
    ).bind(OWNED, OWNED),
  ]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T07:00:00Z'));
  ownerCookie = (await sessionCookie(OWNER, 'password', env)).split(';')[0]!;
  memberCookie = (await sessionCookie(MEMBER, 'password', env)).split(';')[0]!;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeRows();
});

function get(cookie: string, path: string, headers: Record<string, string>) {
  return SELF.fetch(`https://example.com${path}`, { headers: { Cookie: cookie, ...headers } });
}

const share = (level: Level) =>
  env.DB.prepare('UPDATE profiles SET visibility = ? WHERE id = ?').bind(level, OWNED).run();

async function payments(): Promise<{ kind: string; transaction_id: number }[]> {
  return (
    await env.DB.prepare(
      'SELECT kind, transaction_id FROM bill_payments WHERE profile_id = ? ORDER BY id'
    )
      .bind(OWNED)
      .all<{ kind: string; transaction_id: number }>()
  ).results;
}

async function checksFor(cookie: string): Promise<{ bill_name: string; reason: string }[]> {
  const res = await get(cookie, '/api/bills/payments-to-check', {
    'X-Profile-Ids': JSON.stringify([OWNED]),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { checks: { bill_name: string; reason: string }[] }).checks;
}

describe('a profile shared with the household', () => {
  it('View only: a member reads the bills as they are, writing nothing and asked nothing', async () => {
    for (const path of ['/api/bills', '/api/bills/upcoming', '/api/bills/calendar']) {
      const res = await get(memberCookie, path, { 'X-Profile-Id': String(OWNED) });
      expect(res.status, path).toBe(200);
    }
    const listed = (await (
      await get(memberCookie, '/api/bills', { 'X-Profile-Id': String(OWNED) })
    ).json()) as { name: string; paid: boolean }[];
    expect(listed.find((b) => b.name === 'Water')?.paid).toBe(false);
    expect(await checksFor(memberCookie)).toEqual([]);
    expect(await payments()).toEqual([]);
  });

  it("View only: a member isn't told a payment is missing when the bank's charge is in", async () => {
    // Water's charge of 14 Nov pays its 15 Nov date, though nothing is written for a View only
    // read; Gym's charge is 15.00 over, so its 15 Oct is still missed.
    const listed = (await (
      await get(memberCookie, '/api/bills', { 'X-Profile-Id': String(OWNED) })
    ).json()) as { name: string; missed_payment: { occurrence: string } | null }[];
    expect(listed.find((b) => b.name === 'Water')?.missed_payment).toBeNull();
    expect(listed.find((b) => b.name === 'Gym')?.missed_payment).toMatchObject({
      occurrence: '2026-10-15',
    });
    expect(await payments()).toEqual([]);
  });

  it('View and edit: a member reading the bills lets the charges pay them, and is asked the rest', async () => {
    await share('household_shared');
    const listed = (await (
      await get(memberCookie, '/api/bills', { 'X-Profile-Id': String(OWNED) })
    ).json()) as { name: string; paid: boolean }[];
    expect(listed.find((b) => b.name === 'Water')?.paid).toBe(true);
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'matched' })]);
    expect(await checksFor(memberCookie)).toEqual([
      expect.objectContaining({ bill_name: 'Gym', reason: 'amount' }),
    ]);
  });

  it("the owner's own read lets the charges pay, whatever the profile shares", async () => {
    expect(await checksFor(ownerCookie)).toEqual([
      expect.objectContaining({ bill_name: 'Gym', reason: 'amount' }),
    ]);
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'matched' })]);
  });
});

describe('a read whose match fails', () => {
  beforeEach(async () => {
    await env.DB.prepare(
      "CREATE TRIGGER fail_bill_match BEFORE INSERT ON bill_payments BEGIN SELECT RAISE(ABORT, 'refused by the test'); END"
    ).run();
  });

  afterEach(async () => {
    await env.DB.prepare('DROP TRIGGER IF EXISTS fail_bill_match').run();
  });

  /** Whether Water reads paid in the route's answer. */
  const waterPaid: Record<string, (body: unknown) => unknown> = {
    '/api/bills': (body) =>
      (body as { name: string; paid: boolean }[]).find((b) => b.name === 'Water')?.paid,
    '/api/bills/upcoming': (body) =>
      (body as { name: string; paid: boolean }[]).find((b) => b.name === 'Water')?.paid,
    '/api/dashboard': (body) =>
      (body as { upcomingBills: { name: string; paid: boolean }[] }).upcomingBills.find(
        (b) => b.name === 'Water'
      )?.paid,
    '/api/bills/calendar': (body) =>
      Object.values((body as { days: Record<string, { name: string; paid: boolean }[]> }).days)
        .flat()
        .find((b) => b.name === 'Water')?.paid,
  };

  it.each(Object.keys(waterPaid))(
    '%s answers the bills as they are, Water unpaid',
    async (path) => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await get(ownerCookie, path, { 'X-Profile-Id': String(OWNED) });
      expect(res.status).toBe(200);
      expect(waterPaid[path]!(await res.json())).toBe(false);
      expect(await payments()).toEqual([]);
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('bill payments match failed'),
        expect.stringContaining('refused by the test')
      );
      logged.mockRestore();
    }
  );

  it('/api/bills/payments-to-check answers nothing to check', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await checksFor(ownerCookie)).toEqual([]);
    expect(await payments()).toEqual([]);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe('the matcher run twice at once', () => {
  it('writes each payment once', async () => {
    const [first, second] = await Promise.all([
      checkBillPayments(env.DB, OWNED, '2026-11-14'),
      checkBillPayments(env.DB, OWNED, '2026-11-14'),
    ]);
    expect(first).toEqual(second);
    expect(await payments()).toHaveLength(1);
    await checkBillPayments(env.DB, OWNED, '2026-11-14');
    expect(await payments()).toHaveLength(1);
  });
});

// The charges are read on the profile's date index (t.date >= from AND t.date < the day after
// today), not through substr(t.date, 1, 10), which read every row of the profile. A charge stored
// with a time part on today's date is still today's.
describe('the charges the matcher reads', () => {
  it("count a charge dated today with a time part, and none from tomorrow's first instant", async () => {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(OWNED),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local) VALUES (?, 'CITY WATER 12', 40, 'expense', '2026-11-14T23:59:00', 'EUR', 40), (?, 'GYM 7781', 30, 'expense', '2026-11-15T00:00:00', 'EUR', 30)"
      ).bind(OWNED, OWNED),
    ]);
    await checkBillPayments(env.DB, OWNED, '2026-11-14');
    const paid = await payments();
    expect(paid).toHaveLength(1);
    const water = await env.DB.prepare(
      "SELECT id FROM transactions WHERE profile_id = ? AND description = 'CITY WATER 12'"
    )
      .bind(OWNED)
      .first<{ id: number }>();
    expect(paid[0]).toMatchObject({ kind: 'matched', transaction_id: water!.id });
  });

  it('use the date index, with no scan of the profile', async () => {
    const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${MATCH_CHARGES_SQL}`)
      .bind(OWNED, '2026-10-01', '2026-11-15')
      .all<{ detail: string }>();
    const details = plan.results.map((r) => r.detail).join(' | ');
    // The date bounds are in the index search, so D1 reads only the rows in reach.
    expect(details).toMatch(
      /SEARCH t USING (COVERING )?INDEX idx_transactions_profile\w* \(profile_id=\?[^)]* AND date>\? AND date<\?\)/
    );
    expect(details).not.toMatch(/SCAN t\b/);
  });
});

describe("the bank's charge taking the place of a payment made outside the app", () => {
  it("moves the bill's paid date to the charge's day (migration 0055's trigger)", async () => {
    const water = await env.DB.prepare(
      "SELECT id FROM bills WHERE profile_id = ? AND name = 'Water'"
    )
      .bind(OWNED)
      .first<{ id: number }>();
    await env.DB.prepare(
      "INSERT INTO bill_payments (profile_id, bill_id, occurrence, kind, amount, paid_date) VALUES (?, ?, '2026-11-15', 'outside', 40, '2026-11-10')"
    )
      .bind(OWNED, water!.id)
      .run();
    const paidDate = async () =>
      (
        await env.DB.prepare('SELECT last_paid_date FROM bills WHERE id = ?')
          .bind(water!.id)
          .first<{ last_paid_date: string }>()
      )?.last_paid_date;
    expect(await paidDate()).toBe('2026-11-10');

    await checkBillPayments(env.DB, OWNED, '2026-11-14');

    expect(await payments()).toEqual([expect.objectContaining({ kind: 'matched' })]);
    expect(await paidDate()).toBe('2026-11-14');
  });
});

describe('the bills reminder cron', () => {
  const realFetch = globalThis.fetch;
  let mailed: string[] = [];

  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO settings (key, value, profile_id) VALUES ('email_notifications', 'true', ?), ('email_bills_reminders', 'true', ?)"
      ).bind(OWNED, OWNED),
      // Gym is not a bill the reminder lists (a subscription); Water is, due tomorrow.
      env.DB.prepare("UPDATE bills SET due_date = '2026-11-15' WHERE profile_id = ?").bind(OWNED),
    ]);
    (env as unknown as Record<string, string>).RESEND_API_KEY = 'rk_test';
    mailed = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('api.resend.com')) {
        mailed.push(String(init?.body ?? ''));
        return new Response('{"id":"re_1"}', { headers: { 'Content-Type': 'application/json' } });
      }
      return realFetch(input as RequestInfo, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (env as unknown as Record<string, string>).RESEND_API_KEY;
  });

  it('lets the imported charge pay the bill before it decides the bill is due', async () => {
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'matched' })]);
    expect(mailed.filter((body) => body.includes('matching-owner@example.com'))).toEqual([]);
  });

  it('still reminds of a bill no charge has paid', async () => {
    await env.DB.prepare("DELETE FROM transactions WHERE description = 'CITY WATER 12'").run();
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(await payments()).toEqual([]);
    expect(mailed.filter((body) => body.includes('matching-owner@example.com'))).toHaveLength(1);
  });
});
