/**
 * A filter over more ids than D1's bound-parameter cap keeps every id a person picked.
 *
 * The category and tag filters used to cut their lists at 80 ids, because each id took a bound
 * parameter of its own and D1 refuses a statement with more than 100. Lists now go in as one JSON
 * parameter (db.inList), and the cut silently dropped the rest of a selection: a filter by 120
 * categories listed the rows of only 80 of them. Each case here picks 120.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const N = 120;
const ALL_TAG = 1000;
const ids = Array.from({ length: N }, (_, i) => i + 1);

let cookie = '';

beforeAll(async () => {
  for (const t of [
    'transaction_tags',
    'tags',
    'transactions',
    'accounts',
    'categories',
    'profiles',
    'users',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, email, auth_provider, token_version) VALUES (1, 'many-ids@example.test', 'password', 1)"
    ),
    env.DB.prepare("INSERT INTO profiles (id, name, user_id) VALUES (1, 'Primary', 1)"),
    env.DB.prepare(
      "INSERT INTO accounts (id, name, type, balance, starting_balance, profile_id) VALUES (1, 'Checking', 'giro', 0, 0, 1)"
    ),
    env.DB.prepare(`INSERT INTO tags (id, name, profile_id) VALUES (${ALL_TAG}, 'every row', 1)`),
  ]);
  // One expense of 1.00 per category, each with a tag of its own and the shared one.
  const rows = ids.flatMap((i) => [
    env.DB.prepare(
      "INSERT INTO categories (id, name, type, profile_id) VALUES (?, ?, 'expense', 1)"
    ).bind(i, `Category ${i}`),
    env.DB.prepare('INSERT INTO tags (id, name, profile_id) VALUES (?, ?, 1)').bind(i, `Tag ${i}`),
    env.DB.prepare(
      "INSERT INTO transactions (id, date, description, amount, type, account_id, category_id, profile_id) VALUES (?, '2026-03-15', ?, 1, 'expense', 1, ?, 1)"
    ).bind(i, `Row ${i}`, i),
    env.DB.prepare(
      'INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?), (?, ?)'
    ).bind(i, i, i, ALL_TAG),
  ]);
  await env.DB.batch(rows);
  cookie = (await sessionCookie(1, 'password', env)).split(';')[0];
});

async function get<T>(path: string): Promise<T> {
  const res = await SELF.fetch(`https://example.com${path}`, {
    headers: { Cookie: cookie, 'X-Profile-Id': '1' },
  });
  expect(res.status, `${path} answered ${String(res.status)}`).toBe(200);
  return (await res.json()) as T;
}

const all = ids.join(',');

describe(`filters over ${String(N)} ids keep every id`, () => {
  it('lists the rows of every category picked', async () => {
    const body = await get<{ rows: { id: number }[] }>(`/api/transactions?category_ids=${all}`);
    expect(body.rows.map((r) => r.id).sort((a, b) => a - b)).toEqual(ids);
  });

  it('lists the rows of every tag picked', async () => {
    const body = await get<{ rows: { id: number }[] }>(`/api/transactions?tag_ids=${all}`);
    expect(body.rows).toHaveLength(N);
  });

  it('sums the rows of every category picked', async () => {
    const body = await get<{ total_expense: number }>(
      `/api/transactions/summary?category_ids=${all}`
    );
    expect(body.total_expense).toBe(N);
  });

  it('lists a tag’s rows in every category picked', async () => {
    const body = await get<{ rows: unknown[] }>(
      `/api/transactions/by-tag/${String(ALL_TAG)}?category_ids=${all}`
    );
    expect(body.rows).toHaveLength(N);
  });
});
