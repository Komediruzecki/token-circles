/**
 * The bill matcher runs before a read only when one of its inputs could have changed since its last
 * run on the profile (src/billMatching.ts checkBillPayments, migration 0060): a write to the
 * profile's transactions, source records, bills, payments or "Not this one" decisions, another
 * date in the person's zone, another Worker build, or autopay asked to start bills where the last
 * run was not. Otherwise the read answers what that run answered.
 *
 * Each change is made through the route the app uses for it, so a route that writes an input in a
 * way the triggers miss fails here. Invented names, amounts and dates only.
 */
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBillPayments } from '../src/billMatching';
import { dbThatNotes, dbWithStep, realDb, withDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';

const USER = 8861;
const PROFILE = 88610;
const OTHER = 88611;
const ZONE = 'Europe/Zagreb';

let cookie = '';
let account = 0;
let otherAccount = 0;
let category = 0;
let water = 0;
let broadband = 0;
let charge = 0;
let grocery = 0;

/** The matcher's first read of a run (matchInputOf): its active bills. */
const MATCHER_READ = /FROM bills WHERE profile_id = \? AND is_active = 1/;

async function removeRows(): Promise<void> {
  const ids = `${PROFILE}, ${OTHER}`;
  await realDb.batch([
    realDb.prepare(`DELETE FROM bill_match_decisions WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM bill_payments WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM transaction_sources WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM transactions WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM bills WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM loans WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM accounts WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM categories WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM settings WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM import_logs WHERE profile_id IN (${ids})`),
    realDb.prepare(`DELETE FROM profiles WHERE id IN (${ids})`),
    realDb.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
}

const insertedId = async (sql: string, ...binds: unknown[]) =>
  Number(
    (
      await realDb
        .prepare(sql)
        .bind(...binds)
        .run()
    ).meta.last_row_id
  );

beforeEach(async () => {
  await removeRows();
  await realDb.batch([
    realDb
      .prepare(
        "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'matcher-skip@example.com', 'password', 1, 'advanced')"
      )
      .bind(USER),
    realDb
      .prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Skip'), (?, ?, 'Skip two')")
      .bind(PROFILE, USER, OTHER, USER),
    realDb
      .prepare("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)")
      .bind(PROFILE),
  ]);
  account = await insertedId(
    "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, 'Everyday', 'giro', 'EUR', 900)",
    PROFILE
  );
  otherAccount = await insertedId(
    "INSERT INTO accounts (profile_id, name, type, currency, balance) VALUES (?, 'Rainy Day', 'savings', 'EUR', 300)",
    PROFILE
  );
  category = await insertedId(
    "INSERT INTO categories (profile_id, name, type) VALUES (?, 'Household', 'expense')",
    PROFILE
  );
  // Harbor Water falls due on the 15th; its December charge came in on the 14th. A grocery charge
  // pays nothing.
  water = await insertedId(
    `INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active, type)
     VALUES (?, 'Harbor Water', 40, 'monthly', 15, '2026-01-15', 1, 'bill')`,
    PROFILE
  );
  // Quayside Broadband, due on the 10th, has no charge.
  broadband = await insertedId(
    `INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active, type)
     VALUES (?, 'Quayside Broadband', 29, 'monthly', 10, '2026-01-10', 1, 'bill')`,
    PROFILE
  );
  charge = await insertedId(
    `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id)
     VALUES (?, 'HARBOR WATER 5521', 40, 'expense', '2026-12-14', 'EUR', 40, ?)`,
    PROFILE,
    account
  );
  grocery = await insertedId(
    `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id)
     VALUES (?, 'CORNER GROCER', 23.5, 'expense', '2026-12-16', 'EUR', 23.5, ?)`,
    PROFILE,
    account
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(async () => {
  vi.useRealTimers();
  await removeRows();
});

const headers = (more: Record<string, string> = {}) => ({
  Cookie: cookie,
  'X-Time-Zone': ZONE,
  'X-Profile-Id': String(PROFILE),
  'X-Profile-Ids': JSON.stringify([PROFILE]),
  ...more,
});

/** A read, and whether the matcher ran before it. */
async function read(path = '/api/bills'): Promise<{ ran: boolean; body: unknown }> {
  const noted = dbThatNotes(realDb);
  const res = await withDb(noted.db, () =>
    SELF.fetch(`https://example.com${path}`, { headers: headers() })
  );
  expect(res.status, path).toBe(200);
  return {
    ran: noted.statements.some((sql) => MATCHER_READ.test(sql.replace(/\s+/g, ' '))),
    body: await res.json(),
  };
}

/** A read on the suite's own database, for reads at the same moment (withDb swaps it for one). */
async function fetchBills(path = '/api/bills'): Promise<void> {
  const res = await SELF.fetch(`https://example.com${path}`, { headers: headers() });
  expect(res.status, path).toBe(200);
  await res.arrayBuffer();
}

/** A write through the app's route. */
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const res = await SELF.fetch(`https://example.com${path}`, {
    method,
    headers: headers(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  expect(res.status, `${method} ${path}: ${await res.clone().text()}`).toBeLessThan(300);
  return res;
}

/** Reads until the matcher has nothing left to do, then one that skips it. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3 && (await read()).ran; i++);
  expect((await read()).ran, 'a read with nothing changed runs the matcher').toBe(false);
}

const paymentsOf = async (billId: number) =>
  (
    await realDb
      .prepare('SELECT kind, transaction_id FROM bill_payments WHERE bill_id = ? ORDER BY id')
      .bind(billId)
      .all<{ kind: string; transaction_id: number | null }>()
  ).results;

describe('a read with nothing changed', () => {
  it('skips the matcher and answers as the run before it did', async () => {
    const first = await read();
    expect(first.ran).toBe(true);
    // The run linked the charge: its own write leaves the next read to run once more.
    expect(await paymentsOf(water)).toEqual([{ kind: 'matched', transaction_id: charge }]);
    const second = await read();
    expect(second.ran).toBe(true);
    const third = await read();
    expect(third.ran).toBe(false);
    expect(third.body).toEqual(second.body);
  });

  it('answers Payments to check from the stored run, and the Dashboard and the calendar skip too', async () => {
    // 52.00 is more than 5% over the bill's 40.00: asked about, not linked.
    await realDb
      .prepare('UPDATE transactions SET amount = 52, amount_local = 52 WHERE id = ?')
      .bind(charge)
      .run();
    const asked = await read('/api/bills/payments-to-check');
    expect(asked.ran).toBe(true);
    expect(asked.body).toMatchObject({
      checks: [expect.objectContaining({ bill_id: water, transaction_id: charge })],
    });
    for (const path of [
      '/api/bills/payments-to-check',
      '/api/dashboard',
      '/api/bills/calendar',
      '/api/bills/upcoming',
      '/api/bills/linked-transactions',
      '/api/bills',
    ]) {
      const again = await read(path);
      expect(again.ran, path).toBe(false);
      if (path === '/api/bills/payments-to-check') expect(again.body).toEqual(asked.body);
    }
  });

  it("reads where the profile's imports reach once for GET /api/bills, and not at all when it skips", async () => {
    const importedReads = async () => {
      const noted = dbThatNotes(realDb);
      const res = await withDb(noted.db, () =>
        SELF.fetch('https://example.com/api/bills', { headers: headers() })
      );
      expect(res.status).toBe(200);
      return noted.statements.filter((sql) => /idx_transactions_imported/.test(sql)).length;
    };
    await realDb
      .prepare("UPDATE transactions SET import_id = 'imp-1' WHERE id = ?")
      .bind(charge)
      .run();
    expect(await importedReads()).toBe(1);
    await settle();
    expect(await importedReads()).toBe(0);
  });
});

describe('a change to one of its inputs runs the matcher on the next read', () => {
  const changes: [string, () => Promise<unknown>][] = [
    // Transactions.
    [
      'a transaction added',
      () =>
        send('POST', '/api/transactions', {
          description: 'HARBOR WATER LATE FEE',
          amount: 4,
          type: 'expense',
          date: '2026-12-17',
          account_id: account,
        }),
    ],
    [
      'an import',
      () =>
        send('POST', '/api/import/execute', {
          rows: [['2026-12-17', 'HARBOR WATER REFUND', '-3', 'expense']],
          mapping: { date: 0, description: 1, amount: 2, type: 3 },
        }),
    ],
    ['a transaction deleted', () => send('DELETE', `/api/transactions/${charge}`)],
    [
      'a transaction that pays nothing deleted',
      () => send('DELETE', `/api/transactions/${grocery}`),
    ],
    [
      // As an import does when a bank line is a row already in: a source record names it, and the
      // row is imported from then on (src/billMatching.ts importedDays).
      'a source record added for a row already in',
      () =>
        realDb
          .prepare(
            "INSERT INTO transaction_sources (profile_id, transaction_id, kind, posted_date) VALUES (?, ?, 'import', '2026-12-16')"
          )
          .bind(PROFILE, grocery)
          .run(),
    ],
    ['an amount edited', () => send('PUT', `/api/transactions/${charge}`, { amount: 41 })],
    ['a date edited', () => send('PUT', `/api/transactions/${charge}`, { date: '2026-12-13' })],
    [
      'a payee edited',
      () => send('PUT', `/api/transactions/${charge}`, { description: 'HARBOR WATER DEC' }),
    ],
    [
      'an account edited',
      () => send('PUT', `/api/transactions/${charge}`, { account_id: otherAccount }),
    ],
    [
      'a category edited',
      () => send('PUT', `/api/transactions/${charge}`, { category_id: category }),
    ],
    // Bills.
    [
      'a bill added',
      () =>
        send('POST', '/api/bills', {
          name: 'Lantern Broadband',
          amount: 29,
          frequency: 'monthly',
          due_date: '2026-12-20',
          day_of_month: 20,
        }),
    ],
    ['a bill edited', () => send('PUT', `/api/bills/${water}`, { amount: 42 })],
    ['a bill paused', () => send('PUT', `/api/bills/${water}`, { is_active: false })],
    ['a bill deleted', () => send('DELETE', `/api/bills/${broadband}`)],
    // Payments and links.
    [
      'Mark paid outside the app',
      () => send('POST', `/api/bills/${broadband}/mark-paid`, { kind: 'outside' }),
    ],
    [
      'Add payment (the expense written)',
      () => send('POST', `/api/bills/${broadband}/mark-paid`, { kind: 'recorded' }),
    ],
    [
      'Not this one',
      () => send('POST', `/api/bills/${water}/not-this-one`, { transactionId: charge }),
    ],
    [
      // No route changes only a payment's amount; any writer that does is seen all the same.
      "a payment's amount changed",
      () =>
        realDb.prepare('UPDATE bill_payments SET amount = 39 WHERE bill_id = ?').bind(water).run(),
    ],
    ['Forget payee', () => send('POST', `/api/bills/${water}/forget-payee`, {})],
    // Autopay and loans.
    ['autopay turned on', () => send('PUT', `/api/bills/${water}`, { autopay: true })],
  ];

  it.each(changes)('%s', async (_what, change) => {
    await settle();
    await change();
    expect((await read()).ran).toBe(true);
  });

  it('a bill resumed', async () => {
    await send('PUT', `/api/bills/${water}`, { is_active: false });
    await settle();
    await send('PUT', `/api/bills/${water}`, { is_active: true });
    expect((await read()).ran).toBe(true);
  });

  it('a charge linked by Mark paid, and unlinked by its undo', async () => {
    // Over the fit, so the matcher asks about it rather than linking it.
    await realDb
      .prepare('UPDATE transactions SET amount = 52, amount_local = 52 WHERE id = ?')
      .bind(charge)
      .run();
    await settle();
    await send('POST', `/api/bills/${water}/mark-paid`, { transactionId: charge });
    expect((await read()).ran).toBe(true);
    await settle();
    const [payment] = (
      await realDb
        .prepare('SELECT id FROM bill_payments WHERE bill_id = ?')
        .bind(water)
        .all<{ id: number }>()
    ).results;
    await send('POST', `/api/bills/${water}/mark-unpaid`, { paymentId: payment!.id });
    expect((await read()).ran).toBe(true);
  });

  it("autopay's question answered", async () => {
    // A profile that imports, whose import on the bill's account stops on 14 November: autopay
    // asks whether 15 November was paid. The charge is a bakery's now, and pays nothing.
    await realDb
      .prepare(
        "UPDATE transactions SET import_id = 'imp-1', date = '2026-11-14', description = 'BAKERY LANE 3' WHERE id = ?"
      )
      .bind(charge)
      .run();
    await realDb
      .prepare(
        "UPDATE bills SET autopay = 1, autopay_through = '2026-10-15', account_id = ? WHERE id = ?"
      )
      .bind(account, water)
      .run();
    await settle();
    const asked = (await read('/api/bills/payments-to-check')).body as {
      autopay: { bill_id: number; occurrence: string }[];
    };
    expect(asked.autopay).toEqual([expect.objectContaining({ bill_id: water })]);
    await send('POST', `/api/bills/${water}/autopay`, {
      occurrence: asked.autopay[0]!.occurrence,
      add: false,
    });
    expect((await read()).ran).toBe(true);
  });

  it('a loan bound to the bill, and the loan deleted', async () => {
    const loan = await insertedId(
      `INSERT INTO loans (profile_id, name, principal, interest_rate, term_months, start_date)
       VALUES (?, 'Sample Car Loan', 9000, 4.5, 48, '2026-01-01')`,
      PROFILE
    );
    await settle();
    await send('PUT', `/api/bills/${water}`, { loan_id: loan });
    expect((await read()).ran).toBe(true);
    await settle();
    await send('DELETE', `/api/loans/${loan}`);
    expect((await read()).ran).toBe(true);
  });

  it('Delete all transactions', async () => {
    await settle();
    await send('DELETE', '/api/transactions');
    expect((await read()).ran).toBe(true);
  });

  it("a deleted profile takes its run with it, and its inputs don't start again while it exists", async () => {
    await settle();
    const runOf = (id: number) =>
      realDb
        .prepare('SELECT inputs FROM bill_matcher_runs WHERE profile_id = ?')
        .bind(id)
        .first<{ inputs: number }>();
    expect(await runOf(PROFILE)).not.toBeNull();
    await realDb.batch([
      realDb.prepare('DELETE FROM bill_payments WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM bills WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM settings WHERE profile_id = ?').bind(PROFILE),
      realDb.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    ]);
    expect(await runOf(PROFILE)).toBeNull();
  });

  it("a write to another profile leaves this one's run standing", async () => {
    await settle();
    await realDb
      .prepare(
        "INSERT INTO transactions (profile_id, description, amount, type, date) VALUES (?, 'HARBOR WATER 5521', 40, 'expense', '2026-12-14')"
      )
      .bind(OTHER)
      .run();
    expect((await read()).ran).toBe(false);
  });

  it('a transaction moved here from another profile', async () => {
    const elsewhere = await insertedId(
      "INSERT INTO transactions (profile_id, description, amount, type, date) VALUES (?, 'HARBOR WATER 5521', 40, 'expense', '2026-12-13')",
      OTHER
    );
    await settle();
    await realDb
      .prepare('UPDATE transactions SET profile_id = ? WHERE id = ?')
      .bind(PROFILE, elsewhere)
      .run();
    expect((await read()).ran).toBe(true);
  });
});

describe("the person's date", () => {
  it('a new day in their zone runs it, while the UTC date has not moved', async () => {
    // 23:59 in Zagreb (UTC+1) on the 18th.
    vi.setSystemTime(new Date('2026-12-18T22:59:00Z'));
    await settle();
    // 00:01 on the 19th in Zagreb; still the 18th in UTC.
    vi.setSystemTime(new Date('2026-12-18T23:01:00Z'));
    expect((await read()).ran).toBe(true);
    expect((await read()).ran).toBe(false);
  });

  it("a charge dated tomorrow pays the bill once tomorrow comes in the person's zone", async () => {
    // The charge carries the 19th (the bank's posting date): not a charge yet on the 18th.
    await realDb
      .prepare("UPDATE transactions SET date = '2026-12-19' WHERE id = ?")
      .bind(charge)
      .run();
    vi.setSystemTime(new Date('2026-12-18T22:59:00Z'));
    await settle();
    expect(await paymentsOf(water)).toEqual([]);
    vi.setSystemTime(new Date('2026-12-18T23:01:00Z'));
    expect((await read()).ran).toBe(true);
    expect(await paymentsOf(water)).toEqual([{ kind: 'matched', transaction_id: charge }]);
  });
});

describe('another build', () => {
  it('a run stored by an older build runs again', async () => {
    await settle();
    await realDb
      .prepare("UPDATE bill_matcher_runs SET ran_build = 'an-older-build' WHERE profile_id = ?")
      .bind(PROFILE)
      .run();
    expect((await read()).ran).toBe(true);
    expect((await read()).ran).toBe(false);
  });

  it("a run where autopay could not start bills doesn't stand for one where it can", async () => {
    await checkBillPayments(realDb, PROFILE, '2026-12-18', { start: false });
    await checkBillPayments(realDb, PROFILE, '2026-12-18', { start: false });
    const noted = dbThatNotes(realDb);
    await checkBillPayments(noted.db, PROFILE, '2026-12-18', { start: false });
    expect(noted.statements.some((sql) => MATCHER_READ.test(sql))).toBe(false);
    expect((await read()).ran).toBe(true);
  });
});

describe('reads at the same moment', () => {
  it('two reads at once write the payment once, and the read after them settles', async () => {
    await Promise.all([fetchBills(), fetchBills()]);
    expect(await paymentsOf(water)).toEqual([{ kind: 'matched', transaction_id: charge }]);
    await settle();
  });

  it('a write that lands while a run is under way runs the matcher on the next read', async () => {
    await settle();
    // Something to run for: the grocery charge deleted.
    await realDb
      .prepare("DELETE FROM transactions WHERE profile_id = ? AND description = 'CORNER GROCER'")
      .bind(PROFILE)
      .run();
    // Right after this run has read the charges, and before it stores its answer, a second charge
    // for the bill comes in.
    let late = 0;
    const racing = dbWithStep(realDb, /NOT EXISTS \(SELECT 1 FROM bill_payments p/, async () => {
      late = await insertedId(
        `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local, account_id)
         VALUES (?, 'HARBOR WATER 5522', 40, 'expense', '2026-12-17', 'EUR', 40, ?)`,
        PROFILE,
        account
      );
    });
    const res = await withDb(racing.db, () =>
      SELF.fetch('https://example.com/api/bills', { headers: headers() })
    );
    expect(res.status).toBe(200);
    expect(racing.ran()).toBe(true);
    expect(late).toBeGreaterThan(0);
    // The run read the charges before the late one came in, so its answer is not stored as current.
    expect((await read()).ran).toBe(true);
  });

  it('a read while a run is under way after a write runs the matcher too', async () => {
    await settle();
    await realDb.prepare('DELETE FROM transactions WHERE id = ?').bind(grocery).run();
    // While run A is under way (it began after the write), read B looks: the answer kept is from
    // before the write.
    let during: boolean | null = null;
    const racing = dbWithStep(realDb, /NOT EXISTS \(SELECT 1 FROM bill_payments p/, async () => {
      const noted = dbThatNotes(realDb);
      await checkBillPayments(noted.db, PROFILE, '2026-12-18');
      during = noted.statements.some((sql) => MATCHER_READ.test(sql));
    });
    await checkBillPayments(racing.db, PROFILE, '2026-12-18');
    expect(racing.ran()).toBe(true);
    expect(during).toBe(true);
  });

  it('a run that began before a write does not put its answer over that of a run that began after it', async () => {
    await settle();
    // Something for run A to run for.
    await realDb.prepare('DELETE FROM transactions WHERE id = ?').bind(grocery).run();
    // Run A reads the charges; then a charge comes in and run B runs whole, on what is there now.
    const racing = dbWithStep(realDb, /NOT EXISTS \(SELECT 1 FROM bill_payments p/, async () => {
      await realDb
        .prepare(
          "INSERT INTO transactions (profile_id, description, amount, type, date, account_id) VALUES (?, 'CORNER GROCER', 8, 'expense', '2026-12-17', ?)"
        )
        .bind(PROFILE, account)
        .run();
      await checkBillPayments(realDb, PROFILE, '2026-12-18');
    });
    await checkBillPayments(racing.db, PROFILE, '2026-12-18');
    expect(racing.ran()).toBe(true);
    // B's answer is the one kept: nothing was written after B began.
    expect((await read()).ran).toBe(false);
  });

  it("autopay's payment is recorded once when two reads run at once", async () => {
    await realDb.prepare('DELETE FROM transactions WHERE id = ?').bind(charge).run();
    await realDb
      .prepare(
        "UPDATE bills SET autopay = 1, autopay_through = '2026-11-15', account_id = ? WHERE id = ?"
      )
      .bind(account, water)
      .run();
    await Promise.all([fetchBills(), fetchBills(), fetchBills('/api/dashboard')]);
    expect(await paymentsOf(water)).toEqual([
      { kind: 'autopay', transaction_id: expect.any(Number) },
    ]);
    const expenses = await realDb
      .prepare(
        "SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ? AND description = 'Harbor Water'"
      )
      .bind(PROFILE)
      .first<{ n: number }>();
    expect(expenses?.n).toBe(1);
    await settle();
  });
});
