/**
 * A deleted transaction's key (migration 0064, routes/transactions.ts POST): an entry deleted on
 * another device does not come back from the device it waited on.
 *
 * Device A sends a quick entry. It lands, its answer is lost, and A keeps it waiting. The person
 * deletes the transaction on device B. A sends it again, with the same key, and finds no row for
 * it: without a tombstone the Worker stored the entry a second time. Now every path that deletes a
 * keyed row leaves its tombstone, the resend is refused with 410 and CLIENT_KEY_DELETED, and
 * nothing is stored. Deleting the profile, erasing everything and deleting the account leave none.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { sessionCookie } from './helpers/session';
import { CLIENT_KEY } from '../../shared/clientKey.messages';
import { CLIENT_KEY_DELETED } from '../../shared/clientKeyDeleted';

const USER = 9871;
const PROFILE = 98710;
const SPARE = 98711;
const EVERYDAY = 987101;
const GROCERIES = 987102;
const EMAIL = 'key-tombstones@example.com';

const KEY = '3d9a7c21-6e4b-4f80-b15c-2a8e0f9d4c63';
const OTHER_KEY = '8b2e5f10-9c7d-4a36-a4e1-7f3c6d0b2e98';

let cookie = '';

async function wipe(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transaction_key_tombstones WHERE profile_id IN (?, ?)').bind(
      PROFILE,
      SPARE
    ),
    env.DB.prepare('DELETE FROM transactions WHERE profile_id IN (?, ?)').bind(PROFILE, SPARE),
    env.DB.prepare('DELETE FROM categories WHERE profile_id IN (?, ?)').bind(PROFILE, SPARE),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id IN (?, ?)').bind(PROFILE, SPARE),
    env.DB.prepare('DELETE FROM settings WHERE profile_id IN (?, ?)').bind(PROFILE, SPARE),
    env.DB.prepare('DELETE FROM profiles WHERE id IN (?, ?)').bind(PROFILE, SPARE),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(USER),
    // The wipes are rate limited per account: each test starts with its allowance whole.
    env.DB.prepare('DELETE FROM rate_limits WHERE bucket LIKE ?').bind(`%${USER}%`),
  ]);
}

beforeEach(async () => {
  await wipe();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, ?, 'password', 1)"
    ).bind(USER, EMAIL),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Keys')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Spare')").bind(
      SPARE,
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

function send(method: string, path: string, body?: unknown): Promise<Response> {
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

/** What a quick entry sends (CommandBar.tsx, GuidedOrbit.tsx), with its key. */
function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    description: 'Corner bakery',
    amount: 4.2,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: GROCERIES,
    currency: 'EUR',
    amount_local: 4.2,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    account_id: EVERYDAY,
    client_key: KEY,
    ...overrides,
  };
}

async function saved(overrides: Record<string, unknown> = {}): Promise<number> {
  const answer = await send('POST', '/api/transactions', entry(overrides));
  expect(answer.status).toBe(200);
  return ((await answer.json()) as { id: number }).id;
}

async function rows(): Promise<Array<{ id: number; client_key: string | null }>> {
  const { results } = await env.DB.prepare(
    'SELECT id, client_key FROM transactions WHERE profile_id = ? ORDER BY id'
  )
    .bind(PROFILE)
    .all<{ id: number; client_key: string | null }>();
  return results;
}

async function tombstones(
  profiles: readonly number[] = [PROFILE, SPARE]
): Promise<Array<{ profile_id: number; client_key: string; deleted_at: string }>> {
  const { results } = await env.DB.prepare(
    `SELECT profile_id, client_key, deleted_at FROM transaction_key_tombstones
      WHERE profile_id IN (SELECT value FROM json_each(?)) ORDER BY profile_id, client_key`
  )
    .bind(JSON.stringify(profiles))
    .all<{ profile_id: number; client_key: string; deleted_at: string }>();
  return results;
}

async function balance(): Promise<number> {
  const row = await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
    .bind(EVERYDAY)
    .first<{ balance: number }>();
  return row?.balance ?? Number.NaN;
}

describe('an entry sent again after its row was deleted', () => {
  it('is refused with 410 and its code, and nothing is stored', async () => {
    const id = await saved();
    expect((await send('DELETE', `/api/transactions/${String(id)}`)).status).toBe(200);
    expect(await balance()).toBeCloseTo(1000, 2);

    const again = await send('POST', '/api/transactions', entry());

    expect(again.status).toBe(410);
    expect(await again.json()).toEqual({
      error: CLIENT_KEY.deleted,
      code: CLIENT_KEY_DELETED,
    });
    expect(await rows()).toEqual([]);
    // The balance the delete gave back stays.
    expect(await balance()).toBeCloseTo(1000, 2);
  });

  it('is refused with other details too: the key names a deleted entry', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);

    const fixed = await send(
      'POST',
      '/api/transactions',
      entry({ amount: 4.5, amount_local: 4.5 })
    );

    expect(fixed.status).toBe(410);
    expect(await rows()).toEqual([]);
  });

  it('leaves another key free: a new entry saves as before', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);

    const fresh = await send('POST', '/api/transactions', entry({ client_key: OTHER_KEY }));

    expect(fresh.status).toBe(200);
    expect((await rows()).map((row) => row.client_key)).toEqual([OTHER_KEY]);
    expect(await balance()).toBeCloseTo(1000 - 4.2, 2);
  });

  it('keeps the key to its profile: the same key in another profile saves', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);
    await env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, 'Spare', 'giro', 'EUR', 0, 0)"
    )
      .bind(EVERYDAY + 10, SPARE)
      .run();

    const elsewhere = await SELF.fetch('https://example.com/api/transactions', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        'X-Profile-Id': String(SPARE),
      },
      body: JSON.stringify(entry({ category_id: null, account_id: EVERYDAY + 10 })),
    });

    expect(elsewhere.status).toBe(200);
  });

  it('is refused by the database too, for a write that skips the route', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);

    await expect(
      env.DB.prepare(
        "INSERT INTO transactions (description, amount, date, type, profile_id, client_key) VALUES ('Corner bakery', 4.2, '2026-12-18', 'expense', ?, ?)"
      )
        .bind(PROFILE, KEY)
        .run()
    ).rejects.toThrow(CLIENT_KEY_DELETED);
    expect(await rows()).toEqual([]);
  });

  it('is still answered with its row while the row is there', async () => {
    const id = await saved();

    const again = await send('POST', '/api/transactions', entry());

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(id);
    expect(await tombstones()).toEqual([]);
  });
});

describe('each path that deletes a keyed row', () => {
  it('one delete leaves its tombstone, with the instant it was deleted', async () => {
    const id = await saved();
    const before = Date.now();

    await send('DELETE', `/api/transactions/${String(id)}`);

    const [tombstone, ...more] = await tombstones();
    expect(more).toEqual([]);
    expect(tombstone).toMatchObject({ profile_id: PROFILE, client_key: KEY });
    expect(tombstone!.deleted_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Date.parse(tombstone!.deleted_at)).toBeGreaterThanOrEqual(before - 2000);
  });

  it('a bulk delete leaves one for each keyed row, and none for a row with no key', async () => {
    const first = await saved();
    const second = await saved({ client_key: OTHER_KEY });
    const { client_key: _none, ...plain } = entry();
    const keyless = (
      (await (await send('POST', '/api/transactions', plain)).json()) as { id: number }
    ).id;

    const answer = await send('PUT', '/api/transactions/bulk', {
      ids: [first, second, keyless],
      action: 'delete',
    });

    expect(answer.status).toBe(200);
    expect((await tombstones()).map((row) => row.client_key).sort()).toEqual(
      [KEY, OTHER_KEY].sort()
    );
    expect((await send('POST', '/api/transactions', entry())).status).toBe(410);
  });

  it('deleting all transactions leaves them', async () => {
    await saved();
    await saved({ client_key: OTHER_KEY });

    expect((await send('DELETE', '/api/transactions')).status).toBe(200);

    expect(await tombstones()).toHaveLength(2);
    expect((await send('POST', '/api/transactions', entry())).status).toBe(410);
    expect(await rows()).toEqual([]);
  });

  it("clearing the profile's data keeps them: an entry from before stays out", async () => {
    await saved();

    expect((await send('DELETE', '/api/profile/data')).status).toBe(200);

    expect(await tombstones()).toHaveLength(1);
  });

  it('deleting the profile leaves none of its own', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);
    await saved({ client_key: OTHER_KEY });
    await env.DB.prepare(
      "INSERT INTO transaction_key_tombstones (profile_id, client_key, deleted_at) VALUES (?, 'kept-for-spare-01', '2026-12-01T09:00:00.000Z')"
    )
      .bind(SPARE)
      .run();

    expect((await send('DELETE', `/api/profiles/${String(PROFILE)}`)).status).toBe(200);

    expect(await tombstones([PROFILE])).toEqual([]);
    // Another profile's stay.
    expect(await tombstones([SPARE])).toHaveLength(1);
  });

  it('erasing everything leaves none', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);
    await saved({ client_key: OTHER_KEY });

    expect((await send('DELETE', '/api/clear-all')).status).toBe(200);

    expect(await tombstones()).toEqual([]);
  });

  it('deleting the account leaves none', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);
    await saved({ client_key: OTHER_KEY });

    expect((await send('DELETE', '/api/account', { confirm: 'delete' })).status).toBe(200);

    expect(await tombstones()).toEqual([]);
  });

  it('a profile row deleted by any other path takes its tombstones', async () => {
    const id = await saved();
    await send('DELETE', `/api/transactions/${String(id)}`);
    await env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE).run();

    await env.DB.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE).run();

    expect(await tombstones([PROFILE])).toEqual([]);
  });
});
