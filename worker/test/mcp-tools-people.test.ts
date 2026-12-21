/**
 * MCP People Ledger tools: list_people, get_person_rows, mark_loan_rows (dryRun + commit),
 * merge_people (dryRun + commit), and create_transactions with personName & loanRole.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';

const USER_ID = 98510;
const PROFILE_ID = 98511;
let tokenSecret = '';

async function callMcpRaw(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return res.json();
}

async function callMcp(name: string, args: Record<string, unknown> = {}): Promise<any> {
  return (await callMcpRaw(name, args)).result;
}

const unwrap = (result: any): any => {
  if (result?.isError) throw new Error(result.content?.[0]?.text ?? 'MCP tool error');
  return result.structuredContent;
};

beforeAll(async () => {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'mcp-people@example.test', 'pbkdf2$100000$x$y', 'password', 1, 1, 'ultimate')"
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'MCP People', ?)"
  )
    .bind(PROFILE_ID, USER_ID)
    .run();
  tokenSecret = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'mcp-people-token',
      scopes: ['read', 'write', 'import'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
});

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM people WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM categories WHERE profile_id = ?').bind(PROFILE_ID),
    env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(PROFILE_ID),
  ]);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO accounts (id, profile_id, name, type, balance, currency) VALUES (98521, ?, 'Checking', 'giro', 1000, 'EUR')"
    ).bind(PROFILE_ID),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color, icon, exclude_from_totals, holds_loans) VALUES (98531, ?, 'Groceries', 'expense', '#22c55e', 'food', 0, 0)"
    ).bind(PROFILE_ID),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color, icon, exclude_from_totals, holds_loans) VALUES (98532, ?, 'Loans Out', 'expense', '#f59e0b', 'arrow-left-right', 1, 1)"
    ).bind(PROFILE_ID),
    env.DB.prepare(
      "INSERT INTO categories (id, profile_id, name, type, color, icon, exclude_from_totals, holds_loans) VALUES (98533, ?, 'Loans In', 'income', '#10b981', 'refresh-cw', 1, 1)"
    ).bind(PROFILE_ID),
  ]);
});

describe('MCP people ledger tools', () => {
  it('creates loan transactions with personName/loanRole, lists people, and computes running rows & flags', async () => {
    const created = unwrap(
      await callMcp('create_transactions', {
        transactions: [
          {
            date: '2026-05-01',
            description: 'Lent for tickets',
            amount: 80,
            type: 'expense',
            currency: 'EUR',
            accountName: 'Checking',
            categoryName: 'Loans Out',
            personName: 'Ana',
            loanRole: 'lent',
          },
          {
            date: '2026-05-03',
            description: 'Partial payback',
            amount: 30,
            type: 'income',
            currency: 'EUR',
            accountName: 'Checking',
            categoryName: 'Loans In',
            personName: 'ana',
            loanRole: 'repaid',
          },
        ],
      })
    );
    expect(created.imported).toBe(2);

    const listed = unwrap(await callMcp('list_people', {}));
    expect(listed.people).toHaveLength(1);
    expect(listed.people[0].name).toBe('Ana');
    expect(listed.people[0].balances).toEqual([
      expect.objectContaining({ currency: 'EUR', open: 50 }),
    ]);

    const ledger = unwrap(await callMcp('get_person_rows', { personName: 'Ana' }));
    expect(ledger.person.name).toBe('Ana');
    expect(ledger.rows).toHaveLength(2);
    expect(ledger.rows[0].open_after).toBe(80);
    expect(ledger.rows[1].open_after).toBe(50);
    expect(ledger.flag_count).toBe(0);
  });

  it('counts a forgive row in list_people and get_person_rows, and mark_loan_rows refuses it', async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, profile_id, name, name_key) VALUES (98561, ?, 'Ana', 'ana')"
    )
      .bind(PROFILE_ID)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, person_id, loan_role) VALUES (98571, ?, 98521, 98532, 'expense', 100, 100, 'EUR', '2026-05-01', 'Lent for tickets', 98561, 'lent')"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, forgives_person_id) VALUES (98572, ?, NULL, 98531, 'expense', 40, 40, 'EUR', '2026-05-20', 'Forgave the rest of Ana''s loan', 98561)"
      ).bind(PROFILE_ID),
    ]);

    const listed = unwrap(await callMcp('list_people', {}));
    expect(listed.people[0].balances).toEqual([
      expect.objectContaining({ currency: 'EUR', open: 60 }),
    ]);
    const ledger = unwrap(await callMcp('get_person_rows', { personName: 'Ana' }));
    expect(ledger.rows.map((r: any) => [r.id, r.source, r.open_after])).toEqual([
      [98571, 'loan', 100],
      [98572, 'forgiven', 60],
    ]);
    expect(unwrap(await callMcp('get_person_rows', { unnamed: true })).count).toBe(0);

    const marked = await callMcp('mark_loan_rows', {
      transactionIds: [98572],
      personName: 'Ana',
      dryRun: false,
    });
    expect(marked.isError).toBe(true);
    expect(marked.content[0].text).toContain(
      'This row forgives a loan. Delete it to open the loan again.'
    );
  });

  it('lists, searches and sums a forgive row as on no account', async () => {
    await env.DB.prepare(
      "INSERT INTO people (id, profile_id, name, name_key) VALUES (98562, ?, 'Ana', 'ana')"
    )
      .bind(PROFILE_ID)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98573, ?, 98521, 98531, 'expense', 25, 25, 'EUR', '2026-05-03', 'Market')"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, forgives_person_id) VALUES (98574, ?, NULL, 98531, 'expense', 40, 40, 'EUR', '2026-05-20', 'Forgave the rest of Ana''s loan', 98562)"
      ).bind(PROFILE_ID),
    ]);

    const searched = unwrap(await callMcp('list_transactions', { search: 'Forgave' }));
    expect(searched.totalCount).toBe(1);
    expect(searched.rows[0]).toMatchObject({
      id: 98574,
      account_id: null,
      transfer_account_id: null,
      category: 'Groceries',
      amount: 40,
    });
    const all = unwrap(
      await callMcp('list_transactions', { from: '2026-05-01', to: '2026-05-31' })
    );
    expect(all.rows.map((r: any) => r.id)).toEqual([98574, 98573]);
    const onChecking = unwrap(await callMcp('list_transactions', { accountIds: [98521] }));
    expect(onChecking.rows.map((r: any) => r.id)).toEqual([98573]);

    const byAccount = unwrap(await callMcp('summarize_spending', { groupBy: 'account' }));
    expect(byAccount.groups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'No account', total: 40, count: 1 }),
        expect.objectContaining({ key: 'Checking', total: 25, count: 1 }),
      ])
    );
    const byCategory = unwrap(await callMcp('summarize_spending', { groupBy: 'category' }));
    expect(byCategory.groups).toEqual([
      expect.objectContaining({ key: 'Groceries', total: 65, count: 2 }),
    ]);
  });

  it('supports mark_loan_rows and merge_people with dryRun before committing', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description, filed_by, filed_category_id, filed_at) VALUES (98541, ?, 98521, 98531, 'expense', 45, 45, 'EUR', '2026-05-02', 'Paid dinner for Ben', 'keyword', 98531, '2026-05-02T09:00:00.000Z')"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98542, ?, 98521, 98531, 'expense', 20, 20, 'EUR', '2026-05-04', 'Taxi for Ben K')"
      ).bind(PROFILE_ID),
    ]);

    // Dry run mark_loan_rows leaves DB untouched.
    const dryMark = unwrap(
      await callMcp('mark_loan_rows', {
        transactionIds: [98541],
        personName: 'Ben',
        dryRun: true,
      })
    );
    expect(dryMark.dryRun).toBe(true);
    expect(dryMark.count).toBe(1);
    expect(dryMark.wouldCreatePerson).toBe(true);
    expect(unwrap(await callMcp('list_people', {})).people).toHaveLength(0);

    // Commit both under slightly different names, then merge Ben K -> Ben.
    unwrap(
      await callMcp('mark_loan_rows', {
        transactionIds: [98541],
        personName: 'Ben',
        dryRun: false,
      })
    );
    unwrap(
      await callMcp('mark_loan_rows', {
        transactionIds: [98542],
        personName: 'Ben K',
        dryRun: false,
      })
    );

    // A keyword had filed the first one; its loan category is the person's choice.
    expect(
      await env.DB.prepare(
        'SELECT filed_by, filed_category_id, filed_at FROM transactions WHERE id = 98541'
      ).first()
    ).toEqual({ filed_by: null, filed_category_id: null, filed_at: null });

    const beforeMerge = unwrap(await callMcp('list_people', {}));
    expect(beforeMerge.people).toHaveLength(2);
    const ben = beforeMerge.people.find((p: any) => p.name === 'Ben');
    const benK = beforeMerge.people.find((p: any) => p.name === 'Ben K');

    const dryMerge = unwrap(
      await callMcp('merge_people', {
        sourcePersonId: benK.id,
        intoPersonId: ben.id,
        dryRun: true,
      })
    );
    expect(dryMerge.dryRun).toBe(true);
    expect(dryMerge.rowsToMove).toBe(1);

    const committedMerge = unwrap(
      await callMcp('merge_people', {
        sourcePersonId: benK.id,
        intoPersonId: ben.id,
        dryRun: false,
      })
    );
    expect(committedMerge.dryRun).toBe(false);
    expect(committedMerge.mergedRows).toBe(1);

    const afterMerge = unwrap(await callMcp('list_people', {}));
    expect(afterMerge.people).toHaveLength(1);
    expect(afterMerge.people[0].name).toBe('Ben');
    expect(afterMerge.people[0].balances).toEqual([
      expect.objectContaining({ currency: 'EUR', open: 65 }),
    ]);
  });

  it('rejects whitespace-only personName on get_person_rows and mark_loan_rows, and creates distinct loan categories for mixed rows', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98545, ?, 98521, 98531, 'expense', 30, 30, 'EUR', '2026-05-01', 'Mixed out')"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT INTO transactions (id, profile_id, account_id, category_id, type, amount, amount_local, currency, date, description) VALUES (98546, ?, 98521, 98531, 'income', 10, 10, 'EUR', '2026-05-02', 'Mixed in')"
      ).bind(PROFILE_ID),
      // Remove pre-seeded loan categories so mark_loan_rows has to create both sequentially.
      env.DB.prepare('DELETE FROM categories WHERE id IN (98532, 98533)'),
    ]);

    const wsGet = await callMcpRaw('get_person_rows', { personName: '   ' });
    expect(wsGet.result?.isError || wsGet.error).toBeTruthy();

    const wsMark = await callMcpRaw('mark_loan_rows', {
      transactionIds: [98545],
      personName: '   ',
      dryRun: true,
    });
    expect(wsMark.result?.isError || wsMark.error).toBeTruthy();

    const mixed = unwrap(
      await callMcp('mark_loan_rows', {
        transactionIds: [98545, 98546],
        personName: 'Maja',
        dryRun: false,
      })
    );
    expect(mixed.updated).toBe(2);

    const loanCats = (
      await env.DB.prepare(
        'SELECT name, type FROM categories WHERE profile_id = ? AND holds_loans = 1 ORDER BY id'
      )
        .bind(PROFILE_ID)
        .all<{ name: string; type: string }>()
    ).results;
    expect(loanCats).toHaveLength(2);
    expect(new Set(loanCats.map((c) => c.name.toLowerCase())).size).toBe(2);
  });
});
