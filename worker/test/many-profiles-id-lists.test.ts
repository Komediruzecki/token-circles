import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { sessionCookie } from './helpers/session';

// D1 refuses a statement with more than 100 bound parameters. The Worker used to bind one `?` per
// profile id, so an account with more than about 100 profiles in scope got
// `D1_ERROR: too many SQL variables at offset ...: SQLITE_ERROR` and a 500 from the dashboard, net
// worth, people and transfer balances. 150 profiles, each with an account, a category and a few
// rows, keep every one of those lists well past the cap.

const USER = 9150;
const COUNT = 150;
const FIRST_PROFILE = 915001;
const PROFILES = Array.from({ length: COUNT }, (_, i) => FIRST_PROFILE + i);

let cookie = '';

beforeAll(async () => {
  await env.DB.prepare(
    "INSERT INTO users (id, email, auth_provider, token_version) VALUES (?, 'many-profiles@example.com', 'password', 1)"
  )
    .bind(USER)
    .run();
  const statements: D1PreparedStatement[] = [];
  for (const [i, pid] of PROFILES.entries()) {
    const account = 9150000 + i;
    const category = 9151000 + i;
    statements.push(
      env.DB.prepare('INSERT INTO profiles (id, user_id, name) VALUES (?, ?, ?)').bind(
        pid,
        USER,
        `Profile ${i + 1}`
      ),
      env.DB.prepare(
        "INSERT INTO accounts (id, profile_id, name, type, currency, balance) VALUES (?, ?, 'Current', 'checking', 'EUR', 500)"
      ).bind(account, pid),
      env.DB.prepare(
        "INSERT INTO categories (id, profile_id, name, type, color) VALUES (?, ?, 'Groceries', 'expense', '#F97316')"
      ).bind(category, pid),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, account_id, category_id, description, amount, amount_local, currency, type, date) VALUES (?, ?, ?, 'Market', 42, 42, 'EUR', 'expense', '2026-11-10')"
      ).bind(pid, account, category),
      env.DB.prepare(
        "INSERT INTO transactions (profile_id, account_id, description, amount, amount_local, currency, type, date) VALUES (?, ?, 'Pay', 900, 900, 'EUR', 'income', '2026-11-01')"
      ).bind(pid, account)
    );
  }
  // A loan between the first and the last profile, so people and transfer balances have a
  // cross-profile pair to read.
  statements.push(
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, account_id, description, amount, amount_local, currency, date, type, transfer_group_id, transfer_role) VALUES (?, ?, 'Lent for rent', 120, 120, 'EUR', '2026-11-02', 'expense', 'many-profiles-loan', 'borrowed')"
    ).bind(PROFILES[0], 9150000),
    env.DB.prepare(
      "INSERT INTO transactions (profile_id, account_id, description, amount, amount_local, currency, date, type, transfer_group_id, transfer_role) VALUES (?, ?, 'Borrowed for rent', 120, 120, 'EUR', '2026-11-02', 'income', 'many-profiles-loan', 'borrowed')"
    ).bind(PROFILES[COUNT - 1], 9150000 + COUNT - 1)
  );
  await env.DB.batch(statements);
  cookie = (await sessionCookie(USER, 'password', env)).split(';')[0];
});

function get(path: string): Promise<Response> {
  return SELF.fetch(`https://example.com${path}`, {
    headers: {
      Cookie: cookie,
      'X-Profile-Id': String(PROFILES[0]),
      'X-Profile-Ids': JSON.stringify(PROFILES),
    },
  });
}

async function expectOk(path: string): Promise<unknown> {
  const res = await get(path);
  const body = await res.text();
  expect(res.status, `${path} answered ${res.status}: ${body.slice(0, 300)}`).toBe(200);
  return JSON.parse(body);
}

describe(`a user with ${COUNT} profiles in scope`, () => {
  it('GET /api/dashboard answers 200 and counts every profile', async () => {
    const body = (await expectOk('/api/dashboard?year=2026&month=11')) as {
      totalIncome: number;
      totalExpenses: number;
      balance: number;
      expenseByCategory: unknown[];
    };
    // The loan between two of the profiles nets out of a combined view.
    expect(body.totalIncome).toBe(COUNT * 900);
    expect(body.totalExpenses).toBe(COUNT * 42);
    expect(body.balance).toBe(COUNT * 500);
    expect(body.expenseByCategory).toHaveLength(COUNT);
  });

  it('GET /api/dashboard/net-worth answers 200 and sums every account', async () => {
    const body = (await expectOk('/api/dashboard/net-worth')) as {
      totalNetWorth: number;
      accounts: unknown[];
    };
    expect(body.totalNetWorth).toBe(COUNT * 500);
    expect(body.accounts).toHaveLength(COUNT);
  });

  it.each(['keyset=1&limit=50&with_summary=1', 'limit=50'])(
    'GET /api/transactions?%s answers 200 with a page out of every profile',
    async (query) => {
      const body = (await expectOk(`/api/transactions?${query}`)) as {
        rows: Array<{ profile_id: number }>;
        total?: number;
        summary?: { scope_count: number };
      };
      expect(body.rows).toHaveLength(50);
      expect(new Set(body.rows.map((row) => row.profile_id)).size).toBeGreaterThan(1);
      expect(body.summary?.scope_count ?? body.total).toBeGreaterThan(2 * COUNT);
    }
  );

  it('GET /api/people answers 200 and finds the loan to the last profile', async () => {
    const body = (await expectOk('/api/people')) as {
      household_members: Array<{ profile_id: number; balances: Array<{ open: number }> }>;
    };
    expect(body.household_members.map((m) => [m.profile_id, m.balances[0]?.open])).toEqual([
      [PROFILES[COUNT - 1], 120],
    ]);
  });

  it('GET /api/transfers/balances answers 200 and names both ends of the loan', async () => {
    const body = (await expectOk('/api/transfers/balances')) as {
      balances: Array<{ debtorProfileId: number; creditorProfileId: number; amount: number }>;
    };
    expect(body.balances).toEqual([
      expect.objectContaining({
        debtorProfileId: PROFILES[COUNT - 1],
        creditorProfileId: PROFILES[0],
        amount: 120,
      }),
    ]);
  });
});
