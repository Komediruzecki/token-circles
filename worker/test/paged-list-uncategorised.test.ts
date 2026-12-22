/**
 * What the Transactions list counts and shows as without a category when an entry points at a
 * category of another profile. No form makes such an entry, but a ledger can hold one, and
 * shared/uncategorised.ts says it has no category: its profile does not have that one. The list
 * writes the rule in SQL (uncategorisedSql in src/transaction-page.ts). Invented rows only.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER = 8971;
const MINE = 89710;
const OTHER = 89711;

let cookie = '';

async function add(sql: string, ...values: unknown[]): Promise<number> {
  const done = await env.DB.prepare(sql)
    .bind(...values)
    .run();
  return Number(done.meta.last_row_id);
}

beforeAll(async () => {
  await add(
    `INSERT INTO users (id, email, auth_provider, token_version, plan)
     VALUES (?, 'paged-uncategorised@example.com', 'password', 1, 'advanced')`,
    USER
  );
  const categories: Record<number, number> = {};
  for (const [id, name] of [
    [MINE, 'Mine'],
    [OTHER, 'Other'],
  ] as const) {
    await add('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)', id, USER, name);
    await add("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)", id);
    categories[id] = await add(
      "INSERT INTO categories (profile_id, name, type, color) VALUES (?, 'Food', 'expense', '#888888')",
      id
    );
  }
  const entry = (
    description: string,
    date: string,
    type: string,
    categoryId: number | null,
    profileId = MINE
  ) =>
    add(
      `INSERT INTO transactions (profile_id, date, amount, amount_local, currency, type, description, category_id)
       VALUES (?, ?, 10, 10, 'EUR', ?, ?, ?)`,
      profileId,
      date,
      type,
      description,
      categoryId
    );
  await entry('Filed', '2026-03-05', 'expense', categories[MINE]);
  await entry('Not filed', '2026-03-04', 'expense', null);
  await entry('Filed under another profile', '2026-03-03', 'expense', categories[OTHER]);
  await entry('Moved', '2026-03-02', 'transfer', null);
  await entry('Not filed in February', '2026-02-02', 'income', null);
  await entry("The other profile's own", '2026-03-01', 'expense', null, OTHER);
  cookie = await sessionCookie(USER);
});

async function list(query: string): Promise<{
  rows: { description: string }[];
  summary?: { uncategorised: number; uncategorised_all: number };
}> {
  const res = await SELF.fetch(`https://api.test/api/transactions?keyset=1&${query}`, {
    headers: { Cookie: cookie, 'X-Profile-Id': String(MINE) },
  });
  expect(res.status).toBe(200);
  return res.json();
}

describe('the list of entries without a category', () => {
  it('shows an entry filed under a category its profile does not have', async () => {
    const { rows } = await list('uncategorised=1&limit=50');
    expect(rows.map((r) => r.description)).toEqual([
      'Not filed',
      'Filed under another profile',
      'Not filed in February',
    ]);
  });

  it('counts it too, in the dates shown and in all', async () => {
    const { summary } = await list(
      'startDate=2026-03-01&endDate=2026-03-31&limit=50&with_summary=1'
    );
    expect(summary).toMatchObject({ uncategorised: 2, uncategorised_all: 3 });
  });
});
