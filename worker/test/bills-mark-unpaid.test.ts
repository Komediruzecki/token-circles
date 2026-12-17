/**
 * Undo for Mark paid, on the Worker, beyond what the contract scenarios (shared/contract/scenarios/
 * bills.ts and billPayments.ts) send to both runtimes: the paid date of the payment before comes
 * back, a charge the payment only linked is left alone, two undos at once move the money back once,
 * and a restored backup's payments name their bills and expenses under the new ids, made from the
 * bill's own columns when the file is from before bill_payments (migration 0054).
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreBackup } from '../src/backup';
import { sessionCookie } from './helpers/session';

const USER = 71;
const PROFILE = 710;
let cookie = '';

beforeEach(async () => {
  for (const table of [
    'bill_payments',
    'transactions',
    'bills',
    'accounts',
    'settings',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'unpaid@example.com', 'password', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

function request(path: string, body?: unknown, method: 'GET' | 'POST' = 'POST') {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A monthly bill on an account holding 500, last paid on `lastPaid`. */
async function seedBill(lastPaid: string | null) {
  const account = await env.DB.prepare(
    "INSERT INTO accounts (profile_id, name, type, balance) VALUES (?, 'Giro', 'checking', 500)"
  )
    .bind(PROFILE)
    .run();
  const accountId = account.meta.last_row_id as number;
  const bill = await env.DB.prepare(
    `INSERT INTO bills (profile_id, name, amount, frequency, due_date, account_id, last_paid_date)
     VALUES (?, 'Broadband', 30, 'monthly', '2026-01-05', ?, ?)`
  )
    .bind(PROFILE, accountId, lastPaid)
    .run();
  return { accountId, billId: bill.meta.last_row_id as number };
}

const balance = async (id: number) =>
  (await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?').bind(id).first<{
    balance: number;
  }>())!.balance;

const billRow = (id: number) =>
  env.DB.prepare(
    `SELECT last_paid_date, payment_transaction_id, payment_wrote_transaction,
            payment_previous_paid_date FROM bills WHERE id = ?`
  )
    .bind(id)
    .first<Record<string, unknown>>();

const paymentsOf = async (id: number) =>
  (
    await env.DB.prepare(
      `SELECT kind, transaction_id, occurrence, paid_date FROM bill_payments
        WHERE bill_id = ? ORDER BY occurrence`
    )
      .bind(id)
      .all<Record<string, unknown>>()
  ).results;

/** A payment row as the app writes it, which moves the bill's paid date (migration 0054). */
const seedPayment = (billId: number, kind: string, date: string, transactionId: number | null) =>
  env.DB.prepare(
    `INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date)
     VALUES (?, ?, ?, ?, ?, 30, ?)`
  )
    .bind(PROFILE, billId, date, transactionId, kind, date)
    .run();

const LEGACY_CLEARED = {
  payment_transaction_id: null,
  payment_wrote_transaction: null,
  payment_previous_paid_date: null,
};

const transactionCount = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions').first<{ n: number }>())!.n;

describe('undoing Mark paid on the Worker', () => {
  it('puts back the paid date of the payment before', async () => {
    const { billId, accountId } = await seedBill(null);
    await seedPayment(billId, 'outside', '2025-11-05', null);
    expect((await billRow(billId))?.last_paid_date).toBe('2025-11-05');
    const paid = await request(`/api/bills/${billId}/mark-paid`, {});
    expect(paid.status).toBe(200);
    const { transactionId } = (await paid.json()) as { transactionId: number };
    // The bill row's own payment columns stay empty; the bill answers them from its latest payment
    // for a page from before bill_payments.
    expect(await billRow(billId)).toMatchObject(LEGACY_CLEARED);
    const bill = (await (await request(`/api/bills/${billId}`, undefined, 'GET')).json()) as Record<
      string,
      unknown
    >;
    expect(bill).toMatchObject({
      payment_transaction_id: transactionId,
      payment_wrote_transaction: 1,
    });
    expect(await balance(accountId)).toBe(470);

    const undone = await request(`/api/bills/${billId}/mark-unpaid`, { transactionId });
    expect(undone.status).toBe(200);
    expect(await undone.json()).toEqual({ ok: true, last_paid_date: '2025-11-05' });
    expect(await billRow(billId)).toEqual({ last_paid_date: '2025-11-05', ...LEGACY_CLEARED });
    expect(await paymentsOf(billId)).toEqual([
      { kind: 'outside', transaction_id: null, occurrence: '2025-11-05', paid_date: '2025-11-05' },
    ]);
    expect(await balance(accountId)).toBe(500);
    expect(await transactionCount()).toBe(0);
  });

  it('leaves a charge the payment linked rather than wrote', async () => {
    const { billId } = await seedBill(null);
    const taken = await env.DB.prepare(
      `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local)
       VALUES (?, 'BROADBAND CO 12345', 30, 'expense', '2026-12-04', 'EUR', 30)`
    )
      .bind(PROFILE)
      .run();
    await seedPayment(billId, 'confirmed', '2026-12-04', taken.meta.last_row_id as number);
    expect((await billRow(billId))?.last_paid_date).toBe('2026-12-04');

    const undone = await request(`/api/bills/${billId}/mark-unpaid`, {});
    expect(undone.status).toBe(200);
    expect((await billRow(billId))?.last_paid_date).toBeNull();
    expect(await paymentsOf(billId)).toEqual([]);
    expect(await transactionCount()).toBe(1);
  });

  it('moves the money back once when two undos land together', async () => {
    const { billId, accountId } = await seedBill(null);
    const paid = (await (await request(`/api/bills/${billId}/mark-paid`, {})).json()) as {
      transactionId: number;
    };
    const replies = await Promise.all([
      request(`/api/bills/${billId}/mark-unpaid`, { transactionId: paid.transactionId }),
      request(`/api/bills/${billId}/mark-unpaid`, { transactionId: paid.transactionId }),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await balance(accountId)).toBe(500);
    expect(await transactionCount()).toBe(0);
  });
});

describe('restoring a bill with a payment', () => {
  function backup(paymentTransactionId: number | null, billPayments?: unknown[]) {
    return {
      version: '3.0.0',
      export_date: '2026-12-02T00:00:00.000Z',
      storage_mode: 'self-hosted',
      profiles: [{ id: 1, name: 'Main' }],
      categories: [],
      accounts: [],
      transactions: [
        {
          id: 40,
          profile_id: 1,
          account_id: null,
          category_id: null,
          type: 'expense',
          amount: 30,
          amount_local: 30,
          currency: 'EUR',
          date: '2026-12-01',
          description: 'Broadband',
        },
      ],
      bills: [
        {
          id: 9,
          profile_id: 1,
          name: 'Broadband',
          amount: 30,
          frequency: 'monthly',
          due_date: '2026-01-01',
          last_paid_date: '2026-12-01',
          payment_transaction_id: paymentTransactionId,
          payment_wrote_transaction: 1,
          payment_previous_paid_date: '2026-11-01',
        },
      ],
      budgets: [],
      goals: [],
      loans: [],
      settings: {},
      ...(billPayments === undefined ? {} : { billPayments }),
    };
  }

  const restoredPayments = async () =>
    (
      await env.DB.prepare(
        `SELECT bp.kind, bp.occurrence, bp.paid_date, bp.bill_id = b.id AS on_bill,
                bp.transaction_id, t.id AS expense,
                b.payment_transaction_id, b.payment_wrote_transaction, b.payment_previous_paid_date
           FROM bill_payments bp JOIN bills b ON b.id = bp.bill_id
           JOIN profiles p ON p.id = b.profile_id
           LEFT JOIN transactions t ON t.profile_id = b.profile_id
          WHERE p.user_id = ? ORDER BY bp.occurrence`
      )
        .bind(USER)
        .all<Record<string, unknown>>()
    ).results;

  it('names the bill and the expense of each payment under their restored ids', async () => {
    await restoreBackup(
      env,
      USER,
      backup(null, [
        {
          id: 3,
          profile_id: 1,
          bill_id: 9,
          occurrence: '2026-12-01',
          transaction_id: 40,
          kind: 'confirmed',
          amount: 30,
          paid_date: '2026-12-01',
        },
      ])
    );
    const [row] = await restoredPayments();
    expect(row).toMatchObject({ kind: 'confirmed', occurrence: '2026-12-01', on_bill: 1 });
    expect(row!.transaction_id).toBe(row!.expense);
  });

  it('gives a bill from a file made before bill payments the payments its columns name', async () => {
    // The latest payment wrote expense 40; the one before it, on 1 November, has no expense left
    // in the file, so it reads as paid outside the app.
    await restoreBackup(env, USER, backup(40));
    const rows = await restoredPayments();
    expect(rows).toMatchObject([
      { kind: 'outside', occurrence: '2026-11-01', paid_date: '2026-11-01', transaction_id: null },
      { kind: 'recorded', occurrence: '2026-12-01', paid_date: '2026-12-01', ...LEGACY_CLEARED },
    ]);
    expect(rows[1]!.transaction_id).toBe(rows[1]!.expense);

    // A file whose bill names an expense it lacks: the expense with the bill's name, amount and
    // paid date is the one Mark paid wrote, as migration 0054 finds it.
    await restoreBackup(env, USER, backup(4040));
    const found = await restoredPayments();
    expect(found.map((r) => r.kind)).toEqual(['outside', 'recorded']);
    expect(found[1]!.transaction_id).toBe(found[1]!.expense);
  });
});
