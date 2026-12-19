/**
 * A transaction's key is bound to the body it was first sent with (migration 0061,
 * shared/bodyFingerprint.ts, routes/transactions.ts POST), as an idempotency key is in the IETF
 * draft and at Stripe.
 *
 * The full Transactions form keeps its key across retries. Its first Save can be stored with the
 * answer lost on the way; at 2 minutes the person is told the change may still go through, corrects
 * the amount and presses Save again. Answered with the row the first send stored, as a resend is,
 * that Save closed the form saying the transaction was added and dropped the correction. So a key
 * sent again with the same body is answered with its row, as before, and with another body it is
 * refused with 422, the stored row's id and a code the app knows: the app puts the new values on
 * that row. A row stored before the fingerprint has none, and is answered as before. The insert's
 * race path (two sends of one key at once) compares the same way.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { sessionCookie } from './helpers/session';
import { CLIENT_KEY_REUSED } from '../../shared/clientKey';

const USER = 9871;
const PROFILE = 98710;
const EVERYDAY = 987101;
const GROCERIES = 987102;

const KEY = '3c1d9a7e-2b4f-4e8a-9c61-5d0e7f2a8b13';
const OLD_KEY = '7a2e4c90-1f3b-4d6a-8e25-9b0c1d3e5f47';

let cookie = '';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'key-body@example.com', 'password', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Keys')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Everyday', 'giro', 'EUR', 1000, 1000)"
    ).bind(EVERYDAY, PROFILE),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Groceries', 'expense', '#6e9bff')"
    ).bind(GROCERIES, PROFILE),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0];
});

/** A create, naming the profile unless `named` is false (the Worker then writes to its own). */
function create(body: unknown, named = true): Promise<Response> {
  return SELF.fetch('https://example.com/api/transactions', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      ...(named ? { 'X-Profile-Id': String(PROFILE) } : {}),
    },
    body: JSON.stringify(body),
  });
}

/** What the Transactions form sends, with its key. */
function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    description: 'Market run',
    amount: 23.5,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: GROCERIES,
    currency: 'EUR',
    amount_local: 23.5,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    account_id: EVERYDAY,
    client_key: KEY,
    ...overrides,
  };
}

async function rows(): Promise<Array<{ id: number; amount: number }>> {
  const { results } = await env.DB.prepare(
    'SELECT id, amount FROM transactions WHERE profile_id = ? ORDER BY id'
  )
    .bind(PROFILE)
    .all<{ id: number; amount: number }>();
  return results;
}

async function balance(): Promise<number> {
  const row = await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
    .bind(EVERYDAY)
    .first<{ balance: number }>();
  return row?.balance ?? Number.NaN;
}

describe('a key sent again', () => {
  it('with the same body is answered with the row it stored', async () => {
    const saved = (await (await create(entry())).json()) as { id: number };
    // The same values, in another order: the body is read as canonical JSON.
    const { client_key, amount, ...rest } = entry();
    const again = await create({ amount, client_key, ...rest });

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(saved.id);
    expect(await rows()).toEqual([{ id: saved.id, amount: 23.5 }]);
  });

  it('with another body is refused with 422, the stored row and the code, and changes nothing', async () => {
    const saved = (await (await create(entry())).json()) as { id: number };

    const corrected = await create(entry({ amount: 32.5, amount_local: 32.5 }));

    expect(corrected.status).toBe(422);
    const answer = (await corrected.json()) as { code?: string; id?: number; error?: string };
    expect(answer.code).toBe(CLIENT_KEY_REUSED);
    expect(answer.id).toBe(saved.id);
    expect(typeof answer.error).toBe('string');
    expect(await rows()).toEqual([{ id: saved.id, amount: 23.5 }]);
    expect(await balance()).toBeCloseTo(1000 - 23.5, 2);
  });

  it('for a row stored before fingerprints is answered with that row, whatever the body', async () => {
    const stored = await env.DB.prepare(
      "INSERT INTO transactions (description, amount, date, category_id, currency, amount_local, exchange_rate, type, notes, profile_id, account_id, client_key) VALUES ('Market run', 23.5, '2026-12-18', ?, 'EUR', 23.5, 1, 'expense', '', ?, ?, ?)"
    )
      .bind(GROCERIES, PROFILE, EVERYDAY, OLD_KEY)
      .run();
    const id = stored.meta.last_row_id;

    const again = await create(entry({ client_key: OLD_KEY, amount: 32.5, amount_local: 32.5 }));

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(id);
    expect(await rows()).toEqual([{ id, amount: 23.5 }]);
  });
});

describe('two sends of one key, the second meeting the first at the unique index', () => {
  // No X-Profile-Id: the key is not looked up first, so the second send reaches the insert, which
  // the index refuses, and is answered on the race path.
  it('answer the same body with the stored row', async () => {
    const saved = (await (await create(entry(), false)).json()) as { id: number };

    const again = await create(entry(), false);

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(saved.id);
    expect((await rows()).length).toBe(1);
  });

  it('refuse another body with 422 and the stored row', async () => {
    const saved = (await (await create(entry(), false)).json()) as { id: number };

    const corrected = await create(entry({ amount: 32.5, amount_local: 32.5 }), false);

    expect(corrected.status).toBe(422);
    const answer = (await corrected.json()) as { code?: string; id?: number };
    expect(answer.code).toBe(CLIENT_KEY_REUSED);
    expect(answer.id).toBe(saved.id);
    expect(await rows()).toEqual([{ id: saved.id, amount: 23.5 }]);
    expect(await balance()).toBeCloseTo(1000 - 23.5, 2);
  });
});
