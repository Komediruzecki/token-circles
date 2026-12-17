/**
 * Migration 0054 on bills paid before it: each paid bill gets its latest payment as a row, and the
 * payment before it that migration 0053 kept for an undo, filed under the date shared/billSchedule.ts
 * coveredDate gives and linked to the expense Mark paid wrote, exactly as shared/billPayments.ts
 * legacyPaymentRows makes them for a backup from before bill payments. Then the triggers keep each
 * bill's paid date on its latest row. Invented names, amounts and dates only.
 */
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { legacyPaymentRows } from '../../shared/billPayments';
import type { LegacyPaidBill, LegacyTransaction } from '../../shared/billPayments';
import { addDays } from '../../shared/calendarMonths';

const USER_ID = 95400;
const PROFILE_ID = 95401;
const OTHER_PROFILE_ID = 95402;

const TRIGGERS = [
  'bill_payments_when_transaction_deleted',
  'bill_payments_when_bill_deleted',
  'bill_payments_paid_date_after_insert',
  'bill_payments_paid_date_after_delete',
];

function queries(): string[] {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith('0054_'));
  if (!migration) throw new Error('migration 0054 is not in TEST_MIGRATIONS');
  return migration.queries;
}

const isTrigger = (query: string) => query.includes('CREATE TRIGGER');

async function createTriggers(): Promise<void> {
  for (const query of queries().filter(isTrigger)) await env.DB.prepare(query).run();
}

/**
 * Migration 0054 as it ran on a database from before it: no triggers yet. The suite shares one
 * database, so rows it makes for other tests' bills go before the triggers come back.
 */
async function migrate(): Promise<void> {
  for (const name of TRIGGERS) await env.DB.prepare(`DROP TRIGGER IF EXISTS ${name}`).run();
  const before = await env.DB.prepare(
    'SELECT coalesce(max(id), 0) AS id FROM bill_payments'
  ).first<{
    id: number;
  }>();
  for (const query of queries().filter((q) => !isTrigger(q))) await env.DB.prepare(query).run();
  await env.DB.prepare('DELETE FROM bill_payments WHERE id > ? AND profile_id NOT IN (?, ?)')
    .bind(before!.id, PROFILE_ID, OTHER_PROFILE_ID)
    .run();
  await createTriggers();
}

async function account(name: string): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO accounts (profile_id, name, type, balance) VALUES (?, ?, 'checking', 500)`
  )
    .bind(PROFILE_ID, name)
    .run();
  return Number(res.meta.last_row_id);
}

type Fields = Record<string, string | number | null>;

function insert(table: string, fields: Fields) {
  const keys = Object.keys(fields);
  return env.DB.prepare(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
  ).bind(...keys.map((key) => fields[key] ?? null));
}

async function bill(fields: Fields): Promise<number> {
  const res = await insert('bills', {
    profile_id: PROFILE_ID,
    amount: 30,
    frequency: 'monthly',
    ...fields,
  }).run();
  return Number(res.meta.last_row_id);
}

async function tx(fields: Fields): Promise<number> {
  const res = await insert('transactions', {
    profile_id: PROFILE_ID,
    type: 'expense',
    currency: 'EUR',
    ...fields,
  }).run();
  return Number(res.meta.last_row_id);
}

const profileRows = async <T>(sql: string) =>
  (await env.DB.prepare(sql).bind(PROFILE_ID, OTHER_PROFILE_ID).all<T>()).results;

const comparable = (row: Record<string, unknown>) => ({
  bill_id: Number(row.bill_id),
  occurrence: row.occurrence,
  transaction_id: row.transaction_id === null ? null : Number(row.transaction_id),
  kind: row.kind,
  amount: Math.round(Number(row.amount) * 100) / 100,
  paid_date: row.paid_date,
});

const byBillAndDate = (a: { bill_id: number; occurrence: unknown }, b: typeof a) =>
  a.bill_id - b.bill_id || String(a.occurrence).localeCompare(String(b.occurrence));

/** What legacyPaymentRows makes of the profiles' bills and transactions as they are now. */
async function expected() {
  const bills = await profileRows<LegacyPaidBill>('SELECT * FROM bills WHERE profile_id IN (?, ?)');
  const transactions = await profileRows<LegacyTransaction>(
    'SELECT * FROM transactions WHERE profile_id IN (?, ?)'
  );
  return legacyPaymentRows(bills, transactions).map(comparable).sort(byBillAndDate);
}

async function stored() {
  return (
    await profileRows<Record<string, unknown>>(
      'SELECT * FROM bill_payments WHERE profile_id IN (?, ?)'
    )
  )
    .map(comparable)
    .sort(byBillAndDate);
}

async function clear(): Promise<void> {
  for (const table of [
    'bill_payments',
    'bill_match_decisions',
    'transactions',
    'bills',
    'accounts',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE profile_id IN (?, ?)`)
      .bind(PROFILE_ID, OTHER_PROFILE_ID)
      .run();
  }
}

beforeEach(async () => {
  await clear();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM profiles WHERE id IN (?, ?)').bind(PROFILE_ID, OTHER_PROFILE_ID),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER_ID),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'mig54@example.test', 'password', 1)"
    ).bind(USER_ID),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Mine')").bind(
      PROFILE_ID,
      USER_ID
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Other')").bind(
      OTHER_PROFILE_ID,
      USER_ID
    ),
  ]);
});

afterEach(async () => {
  // A failed run must not leave the shared database without its triggers.
  await createTriggers();
  await clear();
});

describe('migration 0054_bill_payments', () => {
  it('makes the rows legacyPaymentRows makes, from each kind of paid bill', async () => {
    const giro = await account('Giro');
    const card = await account('Card');
    // Paid on 3 February for the date due on the 31st, which February has as the 28th; Mark paid's
    // expense was recorded twice, and the first one is the payment's.
    const water = await bill({
      name: 'Example Water',
      amount: 40.25,
      due_date: '2026-01-31',
      day_of_month: 31,
      account_id: giro,
      last_paid_date: '2026-02-03',
    });
    await tx({ description: 'Example Water', amount: 40.25, date: '2026-02-03', account_id: giro });
    await tx({ description: 'Example Water', amount: 40.25, date: '2026-02-03', account_id: giro });
    // On another account, so not Mark paid's expense for this bill.
    await tx({ description: 'Example Water', amount: 40.25, date: '2026-02-03', account_id: card });
    // A renewal paid 25 days ahead of its anniversary pays that anniversary. No expense.
    await bill({
      name: 'Example Insurance',
      amount: 210,
      frequency: 'yearly',
      due_date: '2026-01-11',
      last_paid_date: '2026-12-17',
    });
    // Paid a month before its first due date: filed under the step it was made in.
    await bill({
      name: 'Example Gym',
      amount: 12,
      frequency: 'weekly',
      due_date: '2026-10-31',
      last_paid_date: '2026-10-01',
    });
    // Migration 0053 named the expense Mark paid wrote, and kept the date before it, whose
    // expense is still there.
    const phoneExpense = await tx({ description: 'Example Phone', amount: 30, date: '2026-12-05' });
    await tx({ description: 'Example Phone', amount: 30, date: '2026-11-05' });
    await bill({
      name: 'Example Phone',
      due_date: '2026-01-05',
      last_paid_date: '2026-12-05',
      payment_transaction_id: phoneExpense,
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2026-11-05',
    });
    // Migration 0053 named a charge Mark paid took: in another currency, its base amount counts.
    const musicCharge = await tx({
      description: 'EXAMPLE MUSIC 4471',
      amount: 11.99,
      amount_local: 10.5,
      currency: 'USD',
      date: '2026-12-19',
    });
    await bill({
      name: 'Example Music',
      amount: 10.99,
      due_date: '2026-01-20',
      last_paid_date: '2026-12-19',
      payment_transaction_id: musicCharge,
      payment_wrote_transaction: 0,
    });
    // A daily and a biweekly bill, and one whose two payments fall on one date: the latest keeps it.
    await bill({
      name: 'Example Paper',
      frequency: 'daily',
      due_date: '2026-12-01',
      last_paid_date: '2026-12-10',
    });
    await bill({
      name: 'Example Cleaner',
      frequency: 'biweekly',
      due_date: '2026-11-02',
      last_paid_date: '2026-11-20',
    });
    await bill({
      name: 'Example Parking',
      due_date: '2026-01-15',
      last_paid_date: '2026-12-16',
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2026-12-02',
    });
    // Named an expense in another profile: not this bill's, so it reads as paid outside the app.
    const theirs = await insert('transactions', {
      profile_id: OTHER_PROFILE_ID,
      type: 'expense',
      currency: 'EUR',
      description: 'Example Alarm',
      amount: 30,
      date: '2026-12-08',
    }).run();
    await bill({
      name: 'Example Alarm',
      due_date: '2026-01-08',
      last_paid_date: '2026-12-08',
      payment_transaction_id: Number(theirs.meta.last_row_id),
      payment_wrote_transaction: 1,
    });
    // A weekly bill with no usable first due date counts its steps from its last payment, for the
    // payment before it too.
    await bill({
      name: 'Example Window',
      frequency: 'weekly',
      due_date: 'not a date',
      last_paid_date: '2026-12-10',
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2026-12-01',
    });
    // Never paid, and a paid date with its time still on it.
    await bill({ name: 'Example Unpaid', due_date: '2026-01-09' });
    await bill({
      name: 'Example Stamp',
      due_date: '2026-01-03',
      last_paid_date: '2026-12-03T09:15:00Z',
    });

    const want = await expected();
    await migrate();
    const got = await stored();
    expect(got).toEqual(want);

    // The cases spelled out, so a change to both rules at once still shows.
    expect(got.find((row) => row.bill_id === water)).toEqual({
      bill_id: water,
      occurrence: '2026-02-28',
      transaction_id: expect.any(Number),
      kind: 'recorded',
      amount: 40.25,
      paid_date: '2026-02-03',
    });
    expect(got.map((row) => [row.occurrence, row.kind, row.paid_date])).toEqual(
      expect.arrayContaining([
        ['2027-01-11', 'outside', '2026-12-17'],
        ['2026-09-26', 'outside', '2026-10-01'],
        ['2026-12-05', 'recorded', '2026-12-05'],
        ['2026-11-05', 'recorded', '2026-11-05'],
        ['2026-12-20', 'confirmed', '2026-12-19'],
        ['2026-12-10', 'outside', '2026-12-10'],
        ['2026-11-16', 'outside', '2026-11-20'],
        ['2026-12-15', 'outside', '2026-12-16'],
        ['2026-12-08', 'outside', '2026-12-08'],
        ['2026-12-03', 'outside', '2026-12-03'],
        ['2026-12-10', 'outside', '2026-12-10'],
        ['2026-11-26', 'outside', '2026-12-01'],
      ])
    );
    expect(got.find((row) => row.kind === 'confirmed')).toMatchObject({
      transaction_id: musicCharge,
      amount: 10.5,
    });
    expect(got).toHaveLength(13);

    // What migration 0053 kept is in rows now.
    const legacy = await profileRows<Record<string, unknown>>(
      `SELECT count(*) AS n FROM bills WHERE profile_id IN (?, ?)
          AND (payment_transaction_id IS NOT NULL OR payment_wrote_transaction IS NOT NULL
               OR payment_previous_paid_date IS NOT NULL)`
    );
    expect(legacy[0]!.n).toBe(0);
  });

  it('files every date as coveredDate does, for each frequency, across a year', async () => {
    const shapes: Fields[] = [
      { frequency: 'monthly', due_date: '2026-01-31' },
      { frequency: 'monthly', due_date: 'someday', day_of_month: 15 },
      { frequency: 'yearly', due_date: '2028-02-29' },
      { frequency: 'yearly', due_date: '2026-07-15' },
      { frequency: 'weekly', due_date: '2026-06-03' },
      { frequency: 'biweekly', due_date: '2026-06-03' },
      { frequency: 'daily', due_date: '2026-06-03' },
      { frequency: 'Weekly ', due_date: 'not a date' },
    ];
    const statements = [];
    for (let offset = 0; offset < 400; offset += 4) {
      const day = addDays('2026-01-01', offset);
      for (const shape of shapes) {
        statements.push(
          insert('bills', {
            profile_id: PROFILE_ID,
            name: 'Example Shape',
            amount: 30,
            last_paid_date: day,
            ...shape,
          })
        );
      }
    }
    for (let at = 0; at < statements.length; at += 100) {
      await env.DB.batch(statements.slice(at, at + 100));
    }
    const want = await expected();
    expect(want).toHaveLength(statements.length);
    await migrate();
    expect(await stored()).toEqual(want);
  });

  it("keeps each bill's paid date on its latest row once it has run", async () => {
    const giro = await account('Giro');
    const expense = await tx({
      description: 'Example Phone',
      amount: 30,
      date: '2026-12-05',
      account_id: giro,
    });
    const phone = await bill({
      name: 'Example Phone',
      due_date: '2026-01-05',
      account_id: giro,
      last_paid_date: '2026-12-05',
      payment_transaction_id: expense,
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2026-11-05',
    });
    await migrate();
    const paidDate = async () =>
      (await env.DB.prepare('SELECT last_paid_date FROM bills WHERE id = ?').bind(phone).first<{
        last_paid_date: string | null;
      }>())!.last_paid_date;
    expect(await paidDate()).toBe('2026-12-05');

    // Deleting the expense takes its payment with it: the date before is back.
    await env.DB.prepare('DELETE FROM transactions WHERE id = ?').bind(expense).run();
    expect(await paidDate()).toBe('2026-11-05');
    await insert('bill_payments', {
      profile_id: PROFILE_ID,
      bill_id: phone,
      occurrence: '2027-01-05',
      kind: 'outside',
      amount: 30,
      paid_date: '2027-01-04',
    }).run();
    expect(await paidDate()).toBe('2027-01-04');

    await env.DB.prepare('DELETE FROM bills WHERE id = ?').bind(phone).run();
    const left = await env.DB.prepare('SELECT count(*) AS n FROM bill_payments WHERE bill_id = ?')
      .bind(phone)
      .first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});
