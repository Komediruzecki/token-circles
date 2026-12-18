/**
 * A quick entry's key (migration 0059, routes/transactions.ts POST): an entry the app sends again
 * after an answer that never arrived lands once.
 *
 * The app keeps a quick entry that got no answer on the device and sends it again once there is a
 * connection, with the key it was first sent with (frontend/src/core/entryQueue.ts). When the
 * first send was saved and only its answer was lost, the resend is answered with the row saved
 * then: no second row, and no second move of the account's balance. The key is looked up before
 * the body is checked, since the category it names may have been deleted in between. Keys belong
 * to a profile, and a create without one is stored as before.
 */
import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionCookie } from './helpers/session';
import worker from '../src/index';

const USER = 9861;
const PROFILE = 98610;
const OTHER_PROFILE = 98611;
const EVERYDAY = 986101;
const ELSEWHERE_ACCOUNT = 986102;
const GROCERIES = 986103;
const ELSEWHERE_CATEGORY = 986104;
// A profile another account shares with this one through a household.
const SHARER = 9862;
const HOUSEHOLD = 9863;
const SHARED = 98612;
const SHARED_ACCOUNT = 986105;
const SHARED_CATEGORY = 986106;

const KEY = '0f8c2b1e-5d4a-4c39-9e27-7b1a6c3d2e10';

let cookie = '';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id IN (?, ?, ?)').bind(
      PROFILE,
      OTHER_PROFILE,
      SHARED
    ),
    env.DB.prepare('DELETE FROM categories WHERE profile_id IN (?, ?, ?)').bind(
      PROFILE,
      OTHER_PROFILE,
      SHARED
    ),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id IN (?, ?, ?)').bind(
      PROFILE,
      OTHER_PROFILE,
      SHARED
    ),
    env.DB.prepare('DELETE FROM profiles WHERE id IN (?, ?, ?)').bind(
      PROFILE,
      OTHER_PROFILE,
      SHARED
    ),
    env.DB.prepare('DELETE FROM household_members WHERE household_id = ?').bind(HOUSEHOLD),
    env.DB.prepare('DELETE FROM households WHERE id = ?').bind(HOUSEHOLD),
    env.DB.prepare('DELETE FROM users WHERE id IN (?, ?)').bind(USER, SHARER),
  ]);
  const account = (id: number, profile: number, name: string) =>
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, currency, balance, starting_balance) VALUES (?, ?, ?, 'giro', 'EUR', 1000, 1000)"
    ).bind(id, profile, name);
  const category = (id: number, profile: number) =>
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Groceries', 'expense', '#6e9bff')"
    ).bind(id, profile);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'client-key@example.com', 'password', 1)"
    ).bind(USER),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Keys')").bind(
      PROFILE,
      USER
    ),
    env.DB.prepare("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Elsewhere')").bind(
      OTHER_PROFILE,
      USER
    ),
    account(EVERYDAY, PROFILE, 'Everyday'),
    account(ELSEWHERE_ACCOUNT, OTHER_PROFILE, 'Elsewhere'),
    category(GROCERIES, PROFILE),
    category(ELSEWHERE_CATEGORY, OTHER_PROFILE),
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'client-key-sharer@example.com', 'password', 1)"
    ).bind(SHARER),
    env.DB.prepare("INSERT INTO households (id, name, created_by) VALUES (?, 'Flat', ?)").bind(
      HOUSEHOLD,
      SHARER
    ),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'owner')"
    ).bind(HOUSEHOLD, SHARER),
    env.DB.prepare(
      "INSERT INTO household_members (household_id, user_id, role) VALUES (?, ?, 'member')"
    ).bind(HOUSEHOLD, USER),
    env.DB.prepare(
      "INSERT INTO profiles (id, user_id, name, household_id, visibility) VALUES (?, ?, 'Shared', ?, 'household_shared')"
    ).bind(SHARED, SHARER, HOUSEHOLD),
    account(SHARED_ACCOUNT, SHARED, 'Shared'),
    category(SHARED_CATEGORY, SHARED),
  ]);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0];
});

function create(body: unknown, profile = PROFILE): Promise<Response> {
  return SELF.fetch('https://example.com/api/transactions', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-Profile-Id': String(profile),
    },
    body: JSON.stringify(body),
  });
}

/** What a quick entry sends (CommandBar.tsx, GuidedOrbit.tsx), with its key. */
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

async function rowsIn(profile: number): Promise<Array<Record<string, unknown>>> {
  const { results } = await env.DB.prepare(
    'SELECT id, description, client_key FROM transactions WHERE profile_id = ? ORDER BY id'
  )
    .bind(profile)
    .all<Record<string, unknown>>();
  return results;
}

async function balanceOf(account: number): Promise<number> {
  const row = await env.DB.prepare('SELECT balance FROM accounts WHERE id = ?')
    .bind(account)
    .first<{ balance: number }>();
  return row?.balance ?? Number.NaN;
}

describe('a quick entry sent again with its key', () => {
  it('is answered with the row saved the first time, and lands once', async () => {
    const first = await create(entry());
    expect(first.status).toBe(200);
    const saved = (await first.json()) as { id: number; client_key: string };
    expect(saved.client_key).toBe(KEY);

    const again = await create(entry());

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(saved.id);
    expect(await rowsIn(PROFILE)).toEqual([
      { id: saved.id, description: 'Market run', client_key: KEY },
    ]);
    // The balance moved for one entry, not two.
    expect(await balanceOf(EVERYDAY)).toBeCloseTo(1000 - 23.5, 2);
  });

  it('is answered with the saved row even after its category was deleted', async () => {
    const saved = (await (await create(entry())).json()) as { id: number };
    await env.DB.prepare('UPDATE transactions SET category_id = NULL WHERE id = ?')
      .bind(saved.id)
      .run();
    await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(GROCERIES).run();

    const again = await create(entry());

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(saved.id);
    expect(await rowsIn(PROFILE)).toHaveLength(1);
  });

  it('keeps keys apart by profile', async () => {
    await create(entry());

    const elsewhere = await create(
      entry({ category_id: ELSEWHERE_CATEGORY, account_id: ELSEWHERE_ACCOUNT }),
      OTHER_PROFILE
    );

    expect(elsewhere.status).toBe(200);
    expect(await rowsIn(PROFILE)).toHaveLength(1);
    expect(await rowsIn(OTHER_PROFILE)).toHaveLength(1);
  });

  it('stores entries with different keys, and entries with none, as before', async () => {
    await create(entry());
    await create(entry({ client_key: 'a17e9d42-0c5b-4f8e-8a3d-6b2c9e1f7a54' }));
    const { client_key: _none, ...plain } = entry();
    await create(plain);
    await create(plain);

    const rows = await rowsIn(PROFILE);
    expect(rows).toHaveLength(4);
    expect(rows.filter((row) => row.client_key === null)).toHaveLength(2);
  });

  it('refuses a key that is not one', async () => {
    const refused = await create(entry({ client_key: 'not a key; DROP TABLE' }));

    expect(refused.status).toBe(400);
    const body = (await refused.json()) as { fields: Record<string, string> };
    expect(body.fields.client_key).toBe("This entry's key isn't one Token Circles can use.");
    expect(await rowsIn(PROFILE)).toEqual([]);
  });

  it('answers two sends of one key at once with one row', async () => {
    const [a, b] = await Promise.all([create(entry()), create(entry())]);

    expect([a.status, b.status]).toEqual([200, 200]);
    const ids = [((await a.json()) as { id: number }).id, ((await b.json()) as { id: number }).id];
    expect(ids[0]).toBe(ids[1]);
    expect(await rowsIn(PROFILE)).toHaveLength(1);
    expect(await balanceOf(EVERYDAY)).toBeCloseTo(1000 - 23.5, 2);
  });

  // Review of #887: the write check came first, so a resend to a profile that had turned View
  // only since its first send was saved got a 403, and the app listed a saved entry as not saved.
  it('is answered with the saved row after its profile turned View only', async () => {
    const shared = entry({ category_id: SHARED_CATEGORY, account_id: SHARED_ACCOUNT });
    const first = await create(shared, SHARED);
    expect(first.status).toBe(200);
    const saved = (await first.json()) as { id: number };
    await env.DB.prepare("UPDATE profiles SET visibility = 'household_view' WHERE id = ?")
      .bind(SHARED)
      .run();

    const again = await create(shared, SHARED);

    expect(again.status).toBe(200);
    expect(((await again.json()) as { id: number }).id).toBe(saved.id);
    // A new entry for that profile is refused as before.
    const fresh = await create(
      { ...shared, client_key: 'b26f0c1d-77e3-4a51-9d0e-3c8a2f6e1b97' },
      SHARED
    );
    expect(fresh.status).toBe(403);
    expect(await rowsIn(SHARED)).toHaveLength(1);
  });

  // Review of #887: tags and goals followed the row inside the request only, so a request ended
  // after its commit (the answer lost on the way) left them undone, and the resend, answered by
  // its key, runs neither.
  it('keeps the tagging and goal work alive past the answer', async () => {
    const ctx = createExecutionContext();
    const kept = vi.spyOn(ctx, 'waitUntil');
    const answer = await worker.fetch(
      new Request('https://example.com/api/transactions', {
        method: 'POST',
        headers: {
          Cookie: cookie,
          'Content-Type': 'application/json',
          'X-Profile-Id': String(PROFILE),
        },
        body: JSON.stringify(entry()),
      }),
      env,
      ctx
    );
    await waitOnExecutionContext(ctx);

    expect(answer.status).toBe(200);
    expect(kept).toHaveBeenCalled();
  });
});
