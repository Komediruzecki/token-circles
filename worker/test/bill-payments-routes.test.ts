/**
 * A bill's payments on the Worker, beyond what the contract scenarios (shared/contract/scenarios/
 * billPayments.ts) send to both runtimes: two taps at once record one payment whatever each asks,
 * one charge linked to two bills at once pays one, and the sheet's charges, window and import flag
 * on a fixed date. Invented names, amounts and dates only.
 */
import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { BILL_PAYMENT_MESSAGES, CHARGE_TAKEN } from '../../shared/billPayments';
import { sessionCookie } from './helpers/session';

const USER = 6051;
const PROFILE = 60510;
const OTHER = 60511;
const GIRO = 605100;

let cookie = '';

beforeEach(async () => {
  for (const t of [
    'bill_payments',
    'import_logs',
    'transactions',
    'bills',
    'accounts',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version, plan) VALUES (?, 'bill-payments@example.com', 'password', 1, 'advanced')"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Main')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Side')").bind(
      OTHER,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Giro', 'giro', 'EUR', 1000, 1000)"
    ).bind(GIRO, PROFILE),
  ]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
});

afterEach(() => {
  vi.useRealTimers();
});

function api(path: string, body?: unknown) {
  return SELF.fetch(`https://example.com${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(PROFILE),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A monthly bill due on the 15th, so 14 November is a day before its date. */
async function bill(name = 'Example Streaming'): Promise<number> {
  const res = await env.DB.prepare(
    "INSERT INTO bills (profile_id, name, amount, frequency, due_date, day_of_month, is_active, type, account_id) VALUES (?, ?, 9.99, 'monthly', '2026-01-15', 15, 1, 'subscription', ?)"
  )
    .bind(PROFILE, name, GIRO)
    .run();
  return Number(res.meta.last_row_id);
}

async function charge(
  date: string,
  fields: { profile?: number; amount?: number } = {}
): Promise<number> {
  const res = await env.DB.prepare(
    "INSERT INTO transactions (profile_id, type, description, amount, amount_local, currency, date, account_id) VALUES (?, 'expense', 'EXAMPLE STREAMING', ?, ?, 'EUR', ?, ?)"
  )
    .bind(
      fields.profile ?? PROFILE,
      fields.amount ?? 9.99,
      fields.amount ?? 9.99,
      date,
      fields.profile ? null : GIRO
    )
    .run();
  return Number(res.meta.last_row_id);
}

const rows = async (billId: number) =>
  (
    await env.DB.prepare('SELECT kind, transaction_id FROM bill_payments WHERE bill_id = ?')
      .bind(billId)
      .all<{ kind: string; transaction_id: number | null }>()
  ).results;

const expenseCount = async () =>
  (await env.DB.prepare('SELECT count(*) AS n FROM transactions WHERE profile_id = ?')
    .bind(PROFILE)
    .first<{ n: number }>())!.n;

describe('Mark paid on the Worker', () => {
  it('records one payment when a link, a payment outside the app and an expense land at once', async () => {
    const id = await bill();
    const netflix = await charge('2026-11-14');
    const replies = await Promise.all([
      api(`/api/bills/${id}/mark-paid`, { transactionId: netflix }),
      api(`/api/bills/${id}/mark-paid`, { kind: 'outside' }),
      api(`/api/bills/${id}/mark-paid`, {}),
    ]);
    const statuses = replies.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(2);
    expect(await rows(id)).toHaveLength(1);
    const [row] = await rows(id);
    // Only the recorded payment writes an expense: one more, or none.
    expect(await expenseCount()).toBe(row!.kind === 'recorded' ? 2 : 1);
  });

  it('lets one charge pay one of two bills that link it at once', async () => {
    const first = await bill('Example Streaming');
    const second = await bill('Example Streaming Family');
    const netflix = await charge('2026-11-14');
    const replies = await Promise.all([
      api(`/api/bills/${first}/mark-paid`, { transactionId: netflix }),
      api(`/api/bills/${second}/mark-paid`, { transactionId: netflix }),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const refused = replies.find((r) => r.status === 409)!;
    expect(await refused.json()).toEqual({
      error: BILL_PAYMENT_MESSAGES.chargeTaken,
      code: CHARGE_TAKEN,
    });
    expect([...(await rows(first)), ...(await rows(second))]).toEqual([
      { kind: 'confirmed', transaction_id: netflix },
    ]);
  });

  it("says the charge is taken when another bill links it between this one's checks and its write", async () => {
    const first = await bill('Example Streaming');
    const second = await bill('Example Streaming Family');
    const netflix = await charge('2026-11-14');
    // The other request links the charge just before this one's batch: this one's checks found
    // the charge free, and its guarded insert then writes nothing.
    let raced = false;
    const DB = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === 'batch') {
          return async (statements: D1PreparedStatement[]) => {
            if (!raced) {
              raced = true;
              await target
                .prepare(
                  "INSERT INTO bill_payments (profile_id, bill_id, occurrence, transaction_id, kind, amount, paid_date) VALUES (?, ?, '2026-11-15', ?, 'confirmed', 9.99, '2026-11-14')"
                )
                .bind(PROFILE, first, netflix)
                .run();
            }
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, prop, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const ctx = createExecutionContext();
    const reply = await worker.fetch(
      new Request(`https://example.com/api/bills/${second}/mark-paid`, {
        method: 'POST',
        headers: {
          Cookie: cookie,
          'Content-Type': 'application/json',
          'X-Profile-Id': String(PROFILE),
        },
        body: JSON.stringify({ transactionId: netflix }),
      }),
      { ...env, DB } as unknown as Env,
      ctx
    );
    await waitOnExecutionContext(ctx);
    expect(raced).toBe(true);
    expect(reply.status).toBe(409);
    expect(await reply.json()).toEqual({
      error: BILL_PAYMENT_MESSAGES.chargeTaken,
      code: CHARGE_TAKEN,
    });
    expect(await rows(second)).toEqual([]);
  });

  it('links a charge from either edge of the window, and none from a day outside it', async () => {
    const id = await bill();
    const early = await charge('2026-11-05');
    const late = await charge('2026-11-25');
    const before = await charge('2026-11-04');
    const after = await charge('2026-11-26');
    for (const outside of [before, after]) {
      const reply = await api(`/api/bills/${id}/mark-paid`, { transactionId: outside });
      expect(reply.status).toBe(409);
      expect(await reply.json()).toEqual({ error: BILL_PAYMENT_MESSAGES.chargeTooFar });
    }
    expect((await api(`/api/bills/${id}/mark-paid`, { transactionId: late })).status).toBe(200);
    const undo = await api(`/api/bills/${id}/mark-unpaid`, {});
    expect(undo.status).toBe(200);
    expect((await api(`/api/bills/${id}/mark-paid`, { transactionId: early })).status).toBe(200);
  });
});

describe("a bill's payments sheet on the Worker", () => {
  it('offers the charges in the window, nearest the due date first, and says whether the profile imports', async () => {
    const id = await bill();
    const far = await charge('2026-11-06');
    const near = await charge('2026-11-16');
    const nearToo = await charge('2026-11-14');
    await charge('2026-11-30');
    await charge('2026-11-15', { profile: OTHER });

    const sheet = async () =>
      (await (await api(`/api/bills/${id}/payments`)).json()) as Record<string, unknown>;
    const first = await sheet();
    expect(first).toMatchObject({
      occurrence: '2026-11-15',
      window: { from: '2026-11-05', to: '2026-11-25' },
      imports: false,
      payments: [],
    });
    // A day either side of the date is as near; the older row goes first.
    expect((first.charges as { id: number }[]).map((c) => c.id)).toEqual([near, nearToo, far]);
    expect((first.charges as Record<string, unknown>[])[0]).toEqual({
      id: near,
      date: '2026-11-16',
      description: 'EXAMPLE STREAMING',
      beneficiary: '',
      payor: '',
      amount: 9.99,
      currency: 'EUR',
      amount_local: 9.99,
      account_id: GIRO,
    });

    await env.DB.prepare('INSERT INTO import_logs (profile_id) VALUES (?)').bind(PROFILE).run();
    expect((await sheet()).imports).toBe(true);
  });
});
