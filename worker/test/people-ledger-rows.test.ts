/**
 * Which entries belong to whose ledger, for the rows no form makes but a ledger can hold: a
 * category switched to "holds loans" after an entry in it forgave something, and half of a transfer
 * filed under such a category. The reads find each ledger's rows by several indexes and put them
 * together (ledgerRowsSql in routes/people.ts), so a row found twice must count once.
 * Invented names and amounts only.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

const USER = 8961;
const PROFILE = 89610;

let cookie = '';
let ana = 0;
let bo = 0;

async function add(sql: string, ...values: unknown[]): Promise<number> {
  const done = await env.DB.prepare(sql)
    .bind(...values)
    .run();
  return Number(done.meta.last_row_id);
}

async function get<T>(path: string): Promise<T> {
  const res = await SELF.fetch(`https://api.test${path}`, {
    headers: { Cookie: cookie, 'X-Profile-Id': String(PROFILE) },
  });
  expect(res.status).toBe(200);
  return res.json();
}

const words = (rows: { description: string }[]) => rows.map((r) => r.description);

beforeAll(async () => {
  await add(
    `INSERT INTO users (id, email, auth_provider, token_version, plan)
     VALUES (?, 'ledger-rows@example.com', 'password', 1, 'advanced')`,
    USER
  );
  await add("INSERT INTO profiles (id, user_id, name) VALUES (?, ?, 'Ledgers')", PROFILE, USER);
  await add("INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'EUR', ?)", PROFILE);
  const category = (name: string, holdsLoans: number) =>
    add(
      `INSERT INTO categories (profile_id, name, type, color, holds_loans)
       VALUES (?, ?, 'expense', '#888888', ?)`,
      PROFILE,
      name,
      holdsLoans
    );
  const lent = await category('Lent', 1);
  const gifts = await category('Gifts', 0);
  const person = (name: string) =>
    add(
      'INSERT INTO people (profile_id, name, name_key) VALUES (?, ?, ?)',
      PROFILE,
      name,
      name.toLowerCase()
    );
  ana = await person('Ana');
  bo = await person('Bo');

  const entry = (
    description: string,
    date: string,
    amount: number,
    row: { category?: number; person?: number; forgives?: number; group?: string }
  ) =>
    add(
      `INSERT INTO transactions (profile_id, description, date, amount, amount_local, type, currency,
                                 category_id, person_id, forgives_person_id, transfer_group_id,
                                 transfer_role)
       VALUES (?, ?, ?, ?, ?, 'expense', 'EUR', ?, ?, ?, ?, ?)`,
      PROFILE,
      description,
      date,
      amount,
      amount,
      row.category ?? null,
      row.person ?? null,
      row.forgives ?? null,
      row.group ?? null,
      row.group ? 'gift' : null
    );
  await entry('to Ana', '2026-01-10', 100, { category: lent, person: ana });
  await entry('to Bo', '2026-01-12', 40, { category: lent, person: bo });
  await entry('forgiven', '2026-02-01', 30, { category: gifts, forgives: ana });
  await entry('forgiven, filed as lent', '2026-02-02', 20, { category: lent, forgives: ana });
  await entry('forgiven Ana, names Bo', '2026-02-03', 10, {
    category: lent,
    person: bo,
    forgives: ana,
  });
  await entry('half of a transfer, names Ana', '2026-03-01', 500, {
    category: lent,
    person: ana,
    group: 'ledger-rows-1',
  });
  await entry('to somebody', '2026-03-02', 15, { category: lent });
  await entry('half of a transfer, names nobody', '2026-03-03', 700, {
    category: lent,
    group: 'ledger-rows-2',
  });
  await entry('lunch', '2026-03-04', 12, { category: gifts, person: ana });
  cookie = await sessionCookie(USER);
});

interface Open {
  balances: { currency: string; open: number }[];
}
interface Summary {
  people: (Open & { name: string; row_count: number })[];
  unnamed: Open & { count: number };
}

describe('whose ledger an entry is in', () => {
  it('Ana has her loan and each thing forgiven, once, and no half of a transfer', async () => {
    const ledger = await get<{ rows: { description: string }[] }>(`/api/people/${ana}/rows`);
    expect(words(ledger.rows).sort()).toEqual(
      ['forgiven', 'forgiven Ana, names Bo', 'forgiven, filed as lent', 'to Ana'].sort()
    );
  });

  it("an entry that forgives Ana is not in Bo's ledger, whoever else it names", async () => {
    const ledger = await get<{ rows: { description: string }[] }>(`/api/people/${bo}/rows`);
    expect(words(ledger.rows)).toEqual(['to Bo']);
  });

  it('the entries without a person leave out what forgives and halves of transfers', async () => {
    const ledger = await get<{ rows: { description: string }[] }>('/api/people/unnamed/rows');
    expect(words(ledger.rows)).toEqual(['to somebody']);
  });

  it('the list counts each of them once: 100 lent to Ana and 60 forgiven', async () => {
    const { people, unnamed } = await get<Summary>('/api/people');
    const line = ({ name, row_count, balances }: Summary['people'][number]) => [
      name,
      row_count,
      ...balances.map((b) => b.open),
    ];
    expect(people.map(line)).toEqual([
      ['Ana', 4, 40],
      ['Bo', 1, 40],
    ]);
    expect([unnamed.count, ...unnamed.balances.map((b) => b.open)]).toEqual([1, 15]);
  });
});
