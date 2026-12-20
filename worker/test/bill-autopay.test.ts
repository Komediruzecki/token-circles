/**
 * Autopay records the payment on the Worker (src/billMatching.ts, shared/billAutopay.ts), beyond
 * what the contract scenarios (shared/contract/scenarios/billAutopay.ts) send to both runtimes: a
 * household member the owner shares a profile with as View only reads it as it is, with nothing
 * recorded, while View and edit records; two runs at once, and every write that lands between a
 * run's read and its batch, leave one payment and one expense; and the reminder cron records the
 * payment before it decides the bill is due. Invented names, addresses, amounts and dates only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBillPayments } from '../src/billMatching';
import { runScheduledReminders } from '../src/reminders';
import { BILLS_CRON } from '../src/mailHour';
import { sessionCookie } from './helpers/session';

/**
 * The bills run in the 09:00 hour of UTC's clock on 14 November 2026, which a person whose app
 * never sent a zone is on (src/mailHour.ts).
 */
const BILLS_RUN = new Date('2026-11-14T09:10:00Z');

const OWNER = 6081;
const MEMBER = 6082;
const OWNED = 60810;
const MEMBERS_OWN = 60820;
const HOUSEHOLD = 6089;
const TODAY = '2026-11-14';

const PROFILES = `${OWNED}, ${MEMBERS_OWN}`;
const USERS = `${OWNER}, ${MEMBER}`;

/** This file's rows only: the suite shares one database. */
async function removeRows(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM bill_match_decisions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM transactions WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM bills WHERE profile_id IN (${PROFILES})`),
    env.DB.prepare(`DELETE FROM accounts WHERE profile_id IN (${PROFILES})`),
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
let account = 0;
let water = 0;

beforeEach(async () => {
  await removeRows();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'autopay-owner@example.com', 'password', 1, 'advanced'), (?, 'autopay-member@example.com', 'password', 1, 'advanced')"
    ).bind(OWNER, MEMBER),
    env.DB.prepare(
      "INSERT INTO households (id, name, created_by) VALUES (?, 'Birch Sample House', ?)"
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
  ]);
  account = Number(
    (
      await env.DB.prepare(
        "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, 'Everyday', 'giro', 'EUR', 500)"
      )
        .bind(OWNED)
        .run()
    ).meta.last_row_id
  );
  // Water is due today, the 14th, with autopay on and nothing recorded yet.
  water = Number(
    (
      await env.DB.prepare(
        "INSERT INTO bills (profile_id, name, amount, frequency, due_date, day_of_month, is_active, type, autopay, account_id) VALUES (?, 'Water', 40, 'monthly', '2026-01-14', 14, 1, 'bill', 1, ?)"
      )
        .bind(OWNED, account)
        .run()
    ).meta.last_row_id
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T07:00:00Z'));
  ownerCookie = (await sessionCookie(OWNER, 'password', env)).split(';')[0]!;
  memberCookie = (await sessionCookie(MEMBER, 'password', env)).split(';')[0]!;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeRows();
});

function get(cookie: string, path: string) {
  return SELF.fetch(`https://example.com${path}`, {
    headers: { Cookie: cookie, 'X-Profile-Id': String(OWNED) },
  });
}

const share = (level: 'household_view' | 'household_shared') =>
  env.DB.prepare('UPDATE profiles SET visibility = ? WHERE id = ?').bind(level, OWNED).run();

async function payments(): Promise<{ id: number; kind: string; transaction_id: number | null }[]> {
  return (
    await env.DB.prepare(
      'SELECT id, kind, transaction_id FROM bill_payments WHERE profile_id = ? ORDER BY id'
    )
      .bind(OWNED)
      .all<{ id: number; kind: string; transaction_id: number | null }>()
  ).results;
}

async function expenses(): Promise<{ id: number; date: string; amount: number }[]> {
  return (
    await env.DB.prepare(
      'SELECT id, date, amount FROM transactions WHERE profile_id = ? ORDER BY id'
    )
      .bind(OWNED)
      .all<{ id: number; date: string; amount: number }>()
  ).results;
}

async function balance(): Promise<number> {
  return (await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
    .bind(account)
    .first<{ balance: number }>())!.balance;
}

async function through(): Promise<string | null> {
  return (await env.DB.prepare('SELECT autopay_through FROM bills WHERE id = ?')
    .bind(water)
    .first<{ autopay_through: string | null }>())!.autopay_through;
}

/**
 * The database, with `between` run once just before the first batch: a write that lands after a
 * run has read what it needs and before it writes.
 */
function racing(between: () => Promise<unknown>): D1Database {
  let fired = false;
  return new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          if (!fired) {
            fired = true;
            await between();
          }
          return target.batch(statements);
        };
      }
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

describe('a profile shared with the household', () => {
  it('View only: a member reads the bills as they are, and nothing is recorded', async () => {
    for (const path of ['/api/bills', '/api/bills/upcoming', '/api/bills/calendar']) {
      expect((await get(memberCookie, path)).status, path).toBe(200);
    }
    const listed = (await (await get(memberCookie, '/api/bills')).json()) as { paid: boolean }[];
    expect(listed[0]?.paid).toBe(false);
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
    expect(await balance()).toBe(500);
    expect(await through()).toBeNull();
  });

  it('View and edit: a member reading the bills lets autopay record the payment', async () => {
    await share('household_shared');
    const listed = (await (await get(memberCookie, '/api/bills')).json()) as { paid: boolean }[];
    expect(listed[0]?.paid).toBe(true);
    const [expense] = await expenses();
    expect(expense).toMatchObject({ date: TODAY, amount: 40 });
    expect(await payments()).toEqual([
      expect.objectContaining({ kind: 'autopay', transaction_id: expense!.id }),
    ]);
    expect(await balance()).toBe(460);
    expect(await through()).toBe(TODAY);
  });

  it("the owner's own read records it, whatever the profile shares", async () => {
    expect((await get(ownerCookie, '/api/bills')).status).toBe(200);
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
  });
});

describe('a monthly date at the end of the month', () => {
  it("is recorded in the next month's first days, when nobody read the bills on the day", async () => {
    // Due on the 31st: 30 November. The first read is on 2 December.
    await env.DB.prepare(
      "UPDATE bills SET due_date = ?, day_of_month = 31, autopay_through = '2026-11-01' WHERE id = ?"
    )
      .bind('2026-01-31', water)
      .run();
    await checkBillPayments(env.DB, OWNED, '2026-12-02');
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
    expect(await expenses()).toEqual([expect.objectContaining({ date: '2026-11-30', amount: 40 })]);
    expect(await through()).toBe('2026-11-30');
  });

  it('writes nothing when Mark paid filed a later date between its read and its write', async () => {
    await env.DB.prepare(
      "UPDATE bills SET due_date = ?, day_of_month = 31, autopay_through = '2026-11-01' WHERE id = ?"
    )
      .bind('2026-01-31', water)
      .run();
    await checkBillPayments(
      racing(() =>
        env.DB.prepare(
          "INSERT INTO bill_payments (profile_id, bill_id, occurrence, kind, amount, paid_date) VALUES (?, ?, '2026-12-31', 'outside', 40, '2026-12-02')"
        )
          .bind(OWNED, water)
          .run()
      ),
      OWNED,
      '2026-12-02'
    );
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'outside' })]);
    expect(await expenses()).toEqual([]);
    expect(await balance()).toBe(500);
  });
});

describe('a paused bill resumed', () => {
  it('records no date that passed while it was paused', async () => {
    // Due on the 31st. Autopay recorded up to 1 November; the bill was paused before 30 November.
    vi.setSystemTime(new Date('2026-12-02T07:00:00Z'));
    const cookie = (await sessionCookie(OWNER, 'password', env)).split(';')[0]!;
    await env.DB.prepare(
      "UPDATE bills SET due_date = '2026-01-31', day_of_month = 31, is_active = 0, autopay_through = '2026-11-01' WHERE id = ?"
    )
      .bind(water)
      .run();
    const resumed = await SELF.fetch(`https://example.com/api/bills/${water}`, {
      method: 'PUT',
      headers: {
        Cookie: cookie,
        'X-Profile-Id': String(OWNED),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ is_active: true }),
    });
    expect(resumed.status).toBe(200);
    expect((await get(cookie, '/api/bills')).status).toBe(200);
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
    expect(await through()).toBe('2026-12-01');
  });
});

describe('autopay run twice at once', () => {
  it('records one payment and one expense, and debits the account once', async () => {
    const [first, second] = await Promise.all([
      checkBillPayments(env.DB, OWNED, TODAY),
      checkBillPayments(env.DB, OWNED, TODAY),
    ]);
    expect(first).toEqual(second);
    expect(await payments()).toHaveLength(1);
    expect(await expenses()).toHaveLength(1);
    expect(await balance()).toBe(460);
    await checkBillPayments(env.DB, OWNED, TODAY);
    expect(await payments()).toHaveLength(1);
    expect(await expenses()).toHaveLength(1);
  });

  it('writes nothing when another run recorded the date between its read and its write', async () => {
    await checkBillPayments(
      racing(() => checkBillPayments(env.DB, OWNED, TODAY)),
      OWNED,
      TODAY
    );
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
    expect(await expenses()).toHaveLength(1);
    expect(await balance()).toBe(460);
  });
});

describe('a write between autopay reading and writing', () => {
  it('Mark paid outside the app first: no expense is written', async () => {
    await checkBillPayments(
      racing(() =>
        env.DB.prepare(
          "INSERT INTO bill_payments (profile_id, bill_id, occurrence, kind, amount, paid_date) VALUES (?, ?, ?, 'outside', 40, ?)"
        )
          .bind(OWNED, water, TODAY, TODAY)
          .run()
      ),
      OWNED,
      TODAY
    );
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'outside' })]);
    expect(await expenses()).toEqual([]);
    expect(await balance()).toBe(500);
    // Started from the day before, and nothing recorded.
    expect(await through()).toBe('2026-11-13');
  });

  it('a recorded payment undone first: it is not recorded again', async () => {
    // Another run recorded the date and the person undid it: no row, and autopay_through on it.
    await checkBillPayments(
      racing(() =>
        env.DB.prepare('UPDATE bills SET autopay_through = ? WHERE id = ?').bind(TODAY, water).run()
      ),
      OWNED,
      TODAY
    );
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
    expect(await balance()).toBe(500);
  });

  it("the bank's charge deleted first: the autopay payment and its expense stay", async () => {
    await checkBillPayments(env.DB, OWNED, TODAY);
    const [recorded] = await payments();
    const charge = Number(
      (
        await env.DB.prepare(
          "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id) VALUES (?, 'CITY WATER 12', 40, 'expense', ?, 'EUR', 40, ?)"
        )
          .bind(OWNED, TODAY, account)
          .run()
      ).meta.last_row_id
    );
    await checkBillPayments(
      racing(() => env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(charge).run()),
      OWNED,
      TODAY
    );
    expect(await payments()).toEqual([
      expect.objectContaining({
        id: recorded!.id,
        kind: 'autopay',
        transaction_id: recorded!.transaction_id,
      }),
    ]);
    expect((await expenses()).map((e) => e.id)).toEqual([recorded!.transaction_id]);
    expect(await balance()).toBe(460);
  });

  it("the expense edited first: the bank's charge takes nothing, and the payment stays autopay's", async () => {
    await checkBillPayments(env.DB, OWNED, TODAY);
    const [recorded] = await payments();
    await env.DB.prepare(
      "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id) VALUES (?, 'CITY WATER 12', 40, 'expense', ?, 'EUR', 40, ?)"
    )
      .bind(OWNED, TODAY, account)
      .run();
    // The person changes the expense autopay wrote to 41 while the run is between read and write.
    await checkBillPayments(
      racing(() =>
        env.DB.prepare('UPDATE transactions SET amount = 41, amount_local = 41 WHERE id = ?')
          .bind(recorded!.transaction_id)
          .run()
      ),
      OWNED,
      TODAY
    );
    expect(await payments()).toEqual([
      expect.objectContaining({
        id: recorded!.id,
        kind: 'autopay',
        transaction_id: recorded!.transaction_id,
      }),
    ]);
    expect(await expenses()).toHaveLength(2);
  });

  it("two runs at once with the bank's charge take the expense back once", async () => {
    await checkBillPayments(env.DB, OWNED, TODAY);
    const charge = Number(
      (
        await env.DB.prepare(
          "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id) VALUES (?, 'CITY WATER 12', 40.3, 'expense', ?, 'EUR', 40.3, ?)"
        )
          .bind(OWNED, TODAY, account)
          .run()
      ).meta.last_row_id
    );
    await Promise.all([
      checkBillPayments(env.DB, OWNED, TODAY),
      checkBillPayments(env.DB, OWNED, TODAY),
    ]);
    expect(await payments()).toEqual([
      expect.objectContaining({ kind: 'matched', transaction_id: charge }),
    ]);
    expect((await expenses()).map((e) => e.id)).toEqual([charge]);
    // The charge went in as a row only, moving no balance here: the 40 the autopay expense took
    // comes back once, not twice.
    expect(await balance()).toBe(500);
  });
});

describe('the bills reminder cron', () => {
  const realFetch = globalThis.fetch;
  let mailed: string[] = [];

  beforeEach(async () => {
    await env.DB.prepare(
      "INSERT INTO settings (key, value, profile_id) VALUES ('email_notifications', 'true', ?), ('email_bills_reminders', 'true', ?)"
    )
      .bind(OWNED, OWNED)
      .run();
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

  it('records the payment before it decides the bill is due, so no reminder goes', async () => {
    // Started already: autopay recorded up to 1 November.
    await env.DB.prepare("UPDATE bills SET autopay_through = '2026-11-01' WHERE id = ?")
      .bind(water)
      .run();
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
    expect(await expenses()).toEqual([expect.objectContaining({ date: TODAY })]);
    expect(mailed.filter((body) => body.includes('autopay-owner@example.com'))).toEqual([]);
  });

  it("records on the person's date, in the zone the app last sent", async () => {
    // Honolulu's 09:00 hour on 13 November is 19:00 UTC: Water, due on the 14th, is not due there
    // yet, though UTC's date is the 14th from 00:00.
    await env.DB.prepare("UPDATE users SET time_zone = 'Pacific/Honolulu' WHERE id = ?")
      .bind(OWNER)
      .run();
    await runScheduledReminders(BILLS_CRON, env, new Date('2026-11-13T19:10:00Z'));
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
  });

  it('leaves a bill autopay has not started on alone for a person whose zone it does not know', async () => {
    // No zone stored: the run's date may still be the day before for them, so the cron neither
    // starts autopay nor records; their own first read does.
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
    expect(await through()).toBeNull();
    // With a zone stored, it starts.
    await env.DB.prepare("UPDATE users SET time_zone = 'Europe/Zagreb' WHERE id = ?")
      .bind(OWNER)
      .run();
    await env.DB.prepare('DELETE FROM reminder_dedup WHERE user_id = ?').bind(OWNER).run();
    // Zagreb's 09:00 hour on the 14th: 08:00 UTC.
    await runScheduledReminders(BILLS_CRON, env, new Date('2026-11-14T08:10:00Z'));
    expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
  });

  it('still reminds of a bill without autopay', async () => {
    await env.DB.prepare('UPDATE bills SET autopay = 0 WHERE id = ?').bind(water).run();
    await runScheduledReminders(BILLS_CRON, env, BILLS_RUN);
    expect(await payments()).toEqual([]);
    expect(mailed.filter((body) => body.includes('autopay-owner@example.com'))).toHaveLength(1);
  });
});

describe("the answer to autopay's question", () => {
  it('is refused when it writes nothing', async () => {
    // Water names no account on a profile that imports: 14 September and October are asked about.
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE bills SET account_id = NULL, autopay_through = '2026-09-01' WHERE id = ?"
      ).bind(water),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id, import_id) VALUES (?, 'BAKERY 12', 4.5, 'expense', '2026-11-13', 'EUR', 4.5, ?, 'imp-1')"
      ).bind(OWNED, account),
      // Something keeps the payment row out, after the read said the date was open.
      env.DB.prepare(
        `CREATE TRIGGER keep_out_autopay BEFORE INSERT ON bill_payments
         WHEN NEW.kind = 'autopay' BEGIN SELECT RAISE(IGNORE); END`
      ),
    ]);
    try {
      const answer = await SELF.fetch(`https://example.com/api/bills/${water}/autopay`, {
        method: 'POST',
        headers: {
          Cookie: ownerCookie,
          'X-Profile-Id': String(OWNED),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ occurrence: '2026-09-14' }),
      });
      expect(answer.status).toBe(409);
      expect(await payments()).toEqual([]);
    } finally {
      await env.DB.prepare('DROP TRIGGER IF EXISTS keep_out_autopay').run();
    }
  });
});

describe('who imports', () => {
  it('is worked out once per profile read, from imported rows only', async () => {
    const asked: string[] = [];
    const counting = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === 'prepare') {
          return (sql: string) => {
            asked.push(sql);
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    // Autopay records Water, so the read runs the matcher twice.
    await checkBillPayments(counting, OWNED, TODAY);
    expect(await payments()).toHaveLength(1);
    const imports = asked.filter((sql) => /FROM transaction_sources/.test(sql));
    expect(imports).toHaveLength(1);
    // Each of its queries reads imported rows through an index of its own, not every row of the
    // profile.
    const queries = asked.filter(
      (sql) => /import_id IS NOT NULL|FROM transaction_sources/.test(sql) && /GROUP BY/.test(sql)
    );
    expect(queries.length).toBeGreaterThan(0);
    for (const sql of queries) {
      const plan = (
        await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(OWNED).all<{ detail: string }>()
      ).results
        .map((row) => row.detail)
        .join(' | ');
      expect(plan, sql).toMatch(/idx_transactions_imported|idx_transaction_sources_profile/);
      expect(plan, sql).not.toMatch(/idx_transactions_profile\b(?!_)/);
    }
  });
});

describe('migration 0056', () => {
  it("sets no date: a bill that had autopay on starts on its first read, on that read's date", async () => {
    const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0056_'));
    expect(migration?.queries.some((q) => q.trim().startsWith('UPDATE'))).toBe(false);
    // Had autopay on as a label: due on the 10th, four days before the read and inside the window.
    await env.DB.prepare(
      "UPDATE bills SET due_date = '2026-01-10', day_of_month = 10, autopay_through = NULL WHERE id = ?"
    )
      .bind(water)
      .run();
    await checkBillPayments(env.DB, OWNED, TODAY);
    expect(await payments()).toEqual([]);
    expect(await expenses()).toEqual([]);
    expect(await through()).toBe('2026-11-13');
  });

  it('answers the read when keeping the zone fails', async () => {
    await env.DB.prepare(
      `CREATE TRIGGER refuse_time_zone BEFORE UPDATE OF time_zone ON users
       BEGIN SELECT RAISE(ABORT, 'refused by the test'); END`
    ).run();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const read = await SELF.fetch('https://example.com/api/bills', {
        headers: {
          Cookie: ownerCookie,
          'X-Profile-Id': String(OWNED),
          'X-Time-Zone': 'Europe/Zagreb',
        },
      });
      expect(read.status).toBe(200);
      expect(await payments()).toEqual([expect.objectContaining({ kind: 'autopay' })]);
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
      await env.DB.prepare('DROP TRIGGER IF EXISTS refuse_time_zone').run();
    }
  });

  it('keeps the zone the app sends, for the cron', async () => {
    const read = await SELF.fetch('https://example.com/api/bills', {
      headers: {
        Cookie: ownerCookie,
        'X-Profile-Id': String(OWNED),
        'X-Time-Zone': 'Pacific/Honolulu',
      },
    });
    expect(read.status).toBe(200);
    const user = await env.DB.prepare('SELECT time_zone FROM users WHERE id = ?')
      .bind(OWNER)
      .first<{ time_zone: string | null }>();
    expect(user?.time_zone).toBe('Pacific/Honolulu');
  });
});
