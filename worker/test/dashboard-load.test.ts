/**
 * What one signed-in Dashboard load reads from D1, call by call, for a profile the size of a real
 * one: 5,700 entries over five years, 6 accounts, 30 bills, a balance check a month old. Invented
 * names, amounts and dates only.
 *
 * D1 bills and limits by rows read, and a read that no index serves costs every entry the profile
 * has. The same load read 73,563 rows before these reads found their rows by an index, and about
 * 16,000 after. Each call's cap leaves room for a few rows more, never for another pass over the
 * entries.
 */
import { env, SELF } from 'cloudflare:test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { dbThatCounts, realDb, withDb } from './helpers/racing-db';
import { sessionCookie } from './helpers/session';

const USER = 8951;
const PROFILE = 89510;
const NOW = '2026-12-18T10:00:00Z';
const FIRST_DAY = Date.UTC(2022, 0, 1);
const DAYS = Math.round((Date.UTC(2026, 11, 17) - FIRST_DAY) / 86_400_000);
const ENTRIES = 5700;

let cookie = '';

const dayAt = (n: number) => new Date(FIRST_DAY + n * 86_400_000).toISOString().slice(0, 10);
const two = (n: number) => String(n).padStart(2, '0');

async function add(sql: string, ...values: unknown[]): Promise<number> {
  const done = await realDb
    .prepare(sql)
    .bind(...values)
    .run();
  return Number(done.meta.last_row_id);
}

async function seed(): Promise<void> {
  await add(
    `INSERT INTO users (id, email, auth_provider, token_version, plan)
     VALUES (?, 'dashboard-load@example.com', 'password', 1, 'advanced')`,
    USER
  );
  await add("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Load')", PROFILE, USER);
  await add("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)", PROFILE);
  const accounts: number[] = [];
  for (let i = 0; i < 6; i++) {
    accounts.push(
      await add(
        `INSERT INTO accounts (profile_id, name, type, currency, balance, starting_balance, starting_date)
         VALUES (?, ?, 'giro', 'EUR', 2500, 1000, '2022-01-01')`,
        PROFILE,
        `Account ${i + 1}`
      )
    );
  }
  const categories: number[] = [];
  for (let i = 0; i < 40; i++) {
    categories.push(
      await add(
        "INSERT INTO categories (profile_id, name, type, color) VALUES (?, ?, ?, '#888888')",
        PROFILE,
        `Category ${i + 1}`,
        i < 34 ? 'expense' : 'income'
      )
    );
  }
  const lent = await add(
    `INSERT INTO categories (profile_id, name, type, color, holds_loans)
     VALUES (?, 'Lent', 'expense', '#888888', 1)`,
    PROFILE
  );
  const person = await add(
    "INSERT INTO people (profile_id, name, name_key) VALUES (?, 'Sample Person', 'sample person')",
    PROFILE
  );
  const payees = Array.from({ length: 30 }, (_, i) => `PAYEE${String.fromCharCode(65 + i)}${i}`);
  for (const [i, payee] of payees.entries()) {
    await add(
      `INSERT INTO bills (profile_id, name, amount, frequency, day_of_month, due_date, is_active,
                          type, account_id, payee_pattern)
       VALUES (?, ?, ?, 'monthly', ?, ?, 1, 'subscription', ?, ?)`,
      PROFILE,
      `${payee} plan`,
      9 + i,
      1 + (i % 28),
      `2022-01-${two(1 + (i % 28))}`,
      accounts[i % 6],
      payee.toLowerCase()
    );
  }

  const rows: Record<string, string | number | null>[] = [];
  for (let m = 0; m < 60; m++) {
    for (const [i, payee] of payees.entries()) {
      const date = `${2022 + Math.floor(m / 12)}-${two((m % 12) + 1)}-${two(1 + (i % 28))}`;
      if (date > dayAt(DAYS)) continue;
      rows.push({ d: date, t: `${payee} REF ${m}`, a: 9 + i, ty: 'expense', c: categories[i]! });
    }
  }
  for (let n = 0; rows.length < ENTRIES; n++) {
    const date = dayAt(Math.round((n * 7.3) % DAYS));
    if (n % 14 === 0) {
      // Every other move between two accounts arrives on a day of its own.
      const arrives = n % 28 === 0 ? dayAt(Math.round((n * 7.3) % DAYS) + 1) : null;
      rows.push({ d: date, t: 'MOVE', a: 50, ty: 'transfer', to: accounts[1]!, td: arrives });
    } else if (n % 60 === 1) {
      rows.push({ d: date, t: 'SALARY SAMPLE', a: 2400, ty: 'income', c: categories[36]! });
    } else if (n % 400 === 5) {
      rows.push({ d: date, t: 'LUNCH', a: 12, ty: 'expense', c: lent, p: person });
    } else {
      rows.push({
        d: date,
        t: `SHOP ${n % 90}`,
        a: 5 + (n % 90),
        ty: 'expense',
        c: categories[n % 34]!,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) {
    await add(
      `INSERT INTO transactions (profile_id, description, amount, type, date, currency, amount_local,
                                 account_id, transfer_account_id, transfer_date, category_id, person_id)
       SELECT ?, json_extract(value, '$.t'), json_extract(value, '$.a'), json_extract(value, '$.ty'),
              json_extract(value, '$.d'), 'EUR', json_extract(value, '$.a'), ?,
              json_extract(value, '$.to'), json_extract(value, '$.td'), json_extract(value, '$.c'),
              json_extract(value, '$.p')
         FROM json_each(?)`,
      PROFILE,
      accounts[0],
      JSON.stringify(rows.slice(i, i + 1000))
    );
  }
  for (const account of accounts) {
    await add(
      `INSERT INTO account_anchors (profile_id, account_id, as_of_date, balance, source)
       VALUES (?, ?, '2026-11-20', 2400, 'you')`,
      PROFILE,
      account
    );
  }
  for (let i = 0; i < 12; i++) {
    await add(
      `INSERT INTO budgets (profile_id, category_id, amount, period, start_date)
       VALUES (?, ?, 200, 'monthly', '2025-01-01')`,
      PROFILE,
      categories[i]
    );
  }
}

/** One request, with the rows D1 counted for it and its dearest statement. */
async function rowsReadBy(path: string): Promise<{ status: number; rows: number; most: string }> {
  const counting = dbThatCounts(realDb);
  const res = await withDb(counting.db, () =>
    SELF.fetch(`https://example.com${path}`, {
      headers: {
        Cookie: cookie,
        'X-Time-Zone': 'Europe/Zagreb',
        'X-Profile-Id': String(PROFILE),
        'X-Profile-Ids': JSON.stringify([PROFILE]),
      },
    })
  );
  await res.arrayBuffer();
  const [dearest] = [...counting.noted].sort((a, b) => b.rowsRead - a.rowsRead);
  return {
    status: res.status,
    rows: counting.noted.reduce((sum, s) => sum + s.rowsRead, 0),
    most: `${dearest?.rowsRead}: ${dearest?.sql.replace(/\s+/g, ' ').slice(0, 200)}`,
  };
}

/** The calls of one load (the app's own, 22 Dec 2026), each with the most rows it may read. */
const CALLS: [path: string, most: number][] = [
  // The badges read every entry once, and nothing else on the page may.
  ['/api/transactions/essentials', ENTRIES + 100],
  // A year of entries, and the category of each.
  ['/api/dashboard/charts?months=12&from=2026-01-01&to=2026-12-18', 4000],
  ['/api/analytics/daily-heatmap?year=2026&type=expense', 4000],
  ['/api/dashboard/net-worth?months=12', 3000],
  // Two months of entries for the figures, and four weeks for the change in net worth.
  ['/api/dashboard?month=12&year=2026', 2500],
  ['/api/profiles?counts=0', 100],
  ['/api/bills', 500],
  ['/api/bills/linked-transactions', 500],
  ['/api/budgets', 500],
  ['/api/budgets/alerts?threshold=80', 500],
  ['/api/savings-goals', 500],
  ['/api/categories', 300],
  ['/api/accounts', 300],
  ['/api/loans', 300],
  ['/api/portfolio/holdings', 100],
  ['/api/import-logs', 100],
  ['/api/settings', 100],
  ['/api/tags', 100],
  ['/api/auth/me', 100],
  ['/api/account/state', 100],
  ['/api/billing/status', 100],
  ['/api/households/invites/incoming', 100],
  ['/api/households/joins', 100],
];

beforeAll(async () => {
  await seed();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0]!;
  // The bill matcher records what the entries paid, once, and looks again after its own writes:
  // not a load's own cost.
  await rowsReadBy('/api/bills');
  await rowsReadBy('/api/bills');
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await realDb.batch([
    ...[
      'bill_payments',
      'bill_match_decisions',
      'bills',
      'budgets',
      'account_anchors',
      'transactions',
      'people',
      'categories',
      'accounts',
      'settings',
    ].map((table) => realDb.prepare(`DELETE FROM ${table} WHERE profile_id = ?`).bind(PROFILE)),
    realDb.prepare('DELETE FROM profiles WHERE id = ?').bind(PROFILE),
    realDb.prepare('DELETE FROM users WHERE id = ?').bind(USER),
  ]);
});

describe('the rows one Dashboard load reads', () => {
  it.each(CALLS)('%s reads at most %i', async (path, most) => {
    const read = await rowsReadBy(path);
    expect(read.status).toBe(200);
    expect(read.rows, read.most).toBeLessThanOrEqual(most);
  });

  it('the whole load reads each entry about three times, not thirteen', async () => {
    let all = 0;
    for (const [path] of CALLS) all += (await rowsReadBy(path)).rows;
    expect(all).toBeLessThanOrEqual(3 * ENTRIES);
  });
});

describe('the rows a page of the list reads', () => {
  it.each([
    // The newest 500 for Accounts and Search, with each one's category, person and receipt, and
    // one pass to count the list. It read 28,254.
    ['/api/transactions?limit=500', 9000],
    // Two passes for the counts beside the filters. It read 17,401.
    [
      '/api/transactions?keyset=1&limit=50&startDate=2026-12-01&endDate=2026-12-31&with_summary=1&base=EUR',
      13_000,
    ],
  ])('%s reads at most %i', async (path, most) => {
    const read = await rowsReadBy(path);
    expect(read.status).toBe(200);
    expect(read.rows, read.most).toBeLessThanOrEqual(most);
  });
});
