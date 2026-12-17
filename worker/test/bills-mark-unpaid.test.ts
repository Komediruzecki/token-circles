/**
 * Undo for Mark paid, on the Worker, beyond what the contract scenarios (shared/contract/scenarios/
 * bills.ts) send to both runtimes: the paid date a bill had before the payment comes back, an
 * expense the payment only took is left alone, two undos at once move the money back once, and a
 * restored backup's bill names its payment's expense under the expense's new id.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreBackup } from '../src/backup';
import { sessionCookie } from './helpers/session';

const USER = 71;
const PROFILE = 710;
let cookie = '';

beforeEach(async () => {
  for (const table of ['transactions', 'bills', 'accounts', 'settings', 'profiles', 'users']) {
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

const transactionCount = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM transactions').first<{ n: number }>())!.n;

describe('undoing Mark paid on the Worker', () => {
  it('puts back the paid date the bill had before the payment', async () => {
    const { billId, accountId } = await seedBill('2025-11-05');
    const paid = await request(`/api/bills/${billId}/mark-paid`, {});
    expect(paid.status).toBe(200);
    const { transactionId } = (await paid.json()) as { transactionId: number };
    expect(await billRow(billId)).toMatchObject({
      payment_transaction_id: transactionId,
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2025-11-05',
    });
    expect(await balance(accountId)).toBe(470);

    const undone = await request(`/api/bills/${billId}/mark-unpaid`, { transactionId });
    expect(undone.status).toBe(200);
    expect(await undone.json()).toEqual({ ok: true, last_paid_date: '2025-11-05' });
    expect(await billRow(billId)).toEqual({
      last_paid_date: '2025-11-05',
      payment_transaction_id: null,
      payment_wrote_transaction: null,
      payment_previous_paid_date: null,
    });
    expect(await balance(accountId)).toBe(500);
    expect(await transactionCount()).toBe(0);
  });

  it('leaves an expense the payment took rather than wrote', async () => {
    const { billId } = await seedBill(null);
    const taken = await env.DB.prepare(
      `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local)
       VALUES (?, 'BROADBAND CO 12345', 30, 'expense', '2026-12-04', 'EUR', 30)`
    )
      .bind(PROFILE)
      .run();
    const takenId = taken.meta.last_row_id as number;
    await env.DB.prepare(
      `UPDATE bills SET last_paid_date = '2026-12-04', payment_transaction_id = ?,
              payment_wrote_transaction = 0, payment_previous_paid_date = NULL WHERE id = ?`
    )
      .bind(takenId, billId)
      .run();

    const undone = await request(`/api/bills/${billId}/mark-unpaid`, {});
    expect(undone.status).toBe(200);
    expect((await billRow(billId))?.last_paid_date).toBeNull();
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
  function backup(paymentTransactionId: number | null) {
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
    };
  }

  it("names the payment's expense under its restored id, and none the file lacks", async () => {
    await restoreBackup(env, USER, backup(40));
    const restored = await env.DB.prepare(
      `SELECT b.payment_transaction_id AS paid_by, t.id AS expense
         FROM bills b JOIN profiles p ON p.id = b.profile_id
         JOIN transactions t ON t.profile_id = b.profile_id
        WHERE p.user_id = ?`
    )
      .bind(USER)
      .first<{ paid_by: number; expense: number }>();
    expect(restored?.paid_by).toBe(restored?.expense);

    await restoreBackup(env, USER, backup(4040));
    const orphan = await env.DB.prepare(
      `SELECT b.payment_transaction_id AS paid_by, b.payment_previous_paid_date AS before
         FROM bills b JOIN profiles p ON p.id = b.profile_id WHERE p.user_id = ?`
    )
      .bind(USER)
      .first<{ paid_by: number | null; before: string | null }>();
    expect(orphan).toEqual({ paid_by: null, before: '2026-11-01' });
  });
});
