/**
 * The write tools: append plus curate. There is no update or delete of arbitrary records here
 * by design -- an agent acting on its own analysis should be able to add and to categorize,
 * and mistakes it makes should be additive and reversible.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mintApiToken } from '../src/apitoken';
import { ACCOUNT_TYPES, DEFAULT_ACCOUNT_TYPE } from '../../shared/accountSchema';
import { BUDGET_MESSAGES } from '../../shared/budgetSchema';
import { defaultTagColor, TAG_MESSAGES } from '../../shared/tagSchema';

const USER_ID = 9600;
const PROFILE_ID = 9601;
let secret = '';
let readOnly = '';

async function call(
  name: string,
  args: Record<string, unknown> = {},
  token = secret
): Promise<any> {
  const res = await SELF.fetch('https://api.example.com/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return ((await res.json()) as any).result;
}

const unwrap = (r: any): any => {
  if (r?.isError) throw new Error(r.content[0].text);
  return r.structuredContent;
};

beforeAll(async () => {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (?, 'w@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'W', ?)")
    .bind(PROFILE_ID, USER_ID)
    .run();
  secret = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'w',
      scopes: ['read', 'write'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
  readOnly = (
    await mintApiToken(env.DB, USER_ID, {
      name: 'ro',
      scopes: ['read'],
      defaultProfileId: PROFILE_ID,
    })
  ).secret;
});

describe('write tools', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM transactions WHERE profile_id = ?').bind(PROFILE_ID).run();
    await env.DB.prepare('DELETE FROM tag_rules WHERE profile_id = ?').bind(PROFILE_ID).run();
    await env.DB.prepare('DELETE FROM budgets WHERE profile_id = ?').bind(PROFILE_ID).run();
  });

  it('create_account then create_transactions, with duplicates reported', async () => {
    const account = unwrap(
      await call('create_account', { name: 'Savings', type: 'savings', currency: 'EUR' })
    );
    expect(account.id).toBeGreaterThan(0);

    const rows = [
      {
        date: '2026-03-01',
        description: 'Book',
        amount: -12.5,
        type: 'expense',
        accountName: 'Savings',
      },
      {
        date: '2026-03-02',
        description: 'Coffee',
        amount: -3.2,
        type: 'expense',
        accountName: 'Savings',
      },
    ];
    const first = unwrap(await call('create_transactions', { transactions: rows }));
    expect(first.imported).toBe(2);

    const again = unwrap(await call('create_transactions', { transactions: rows }));
    expect(again.imported).toBe(0);
    expect(again.duplicates).toBe(2);

    const count = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(count?.n).toBe(2);
  });

  // The tool stored any string as the type: one the app does not have failed the app's account
  // list, every account with it.
  it('create_account refuses a type the app does not have, and stores nothing', async () => {
    const result = await call('create_account', {
      name: 'Card sock_drawer',
      type: 'sock_drawer',
      currency: 'EUR',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('type');
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM accounts WHERE profile_id = ? AND name LIKE 'Card%'"
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(count?.n).toBe(0);

    const plain = unwrap(await call('create_account', { name: 'Card plain', currency: 'EUR' }));
    const stored = await env.DB.prepare('SELECT type FROM accounts WHERE id = ?')
      .bind(plain.id)
      .first<{ type: string }>();
    expect(stored?.type).toBe(DEFAULT_ACCOUNT_TYPE);
  });

  // Every balance of a profile adds up in its currency. The tool stored any three letters, EUR when
  // none were given, so a profile in dollars got an account that said euros.
  describe("create_account and the profile's currency", () => {
    const MONEY = 9602;
    const make = (args: Record<string, unknown>) =>
      call('create_account', { profileId: MONEY, ...args });
    const labels = async () => {
      const { results } = await env.DB.prepare(
        'SELECT name, currency FROM accounts WHERE profile_id = ? ORDER BY id'
      )
        .bind(MONEY)
        .all<{ name: string; currency: string }>();
      return results.map((row) => `${row.name} ${row.currency}`);
    };
    const counted = async () =>
      (
        await env.DB.prepare("SELECT value FROM settings WHERE profile_id = ? AND key = 'currency'")
          .bind(MONEY)
          .first<{ value: string }>()
      )?.value ?? null;

    /** What a call is told that names another one, whether the profile chose its own or never did. */
    const refusal = (code: string) =>
      `This profile counts in ${code}. Leave currency out, or send ${code}. In the app's Settings another one can be chosen only while the profile has no accounts and no transactions. Nothing was added.`;

    beforeEach(async () => {
      await env.DB.prepare("INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (?, 'M', ?)")
        .bind(MONEY, USER_ID)
        .run();
      await env.DB.prepare('DELETE FROM accounts WHERE profile_id = ?').bind(MONEY).run();
      await env.DB.prepare('DELETE FROM settings WHERE profile_id = ?').bind(MONEY).run();
    });

    it('takes the one the profile counts in when none is given', async () => {
      await env.DB.prepare(
        "INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'USD', ?)"
      )
        .bind(MONEY)
        .run();
      unwrap(await make({ name: 'Everyday' }));
      unwrap(await make({ name: 'Savings', currency: 'usd' }));
      expect(await labels()).toEqual(['Everyday USD', 'Savings USD']);
    });

    it('refuses another one, says which it is, and stores nothing', async () => {
      await env.DB.prepare(
        "INSERT INTO settings (key, value, profile_id) VALUES ('currency', 'USD', ?)"
      )
        .bind(MONEY)
        .run();
      const refused = await make({ name: 'Trip', currency: 'GBP' });
      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toBe(refusal('USD'));
      expect(await labels()).toEqual([]);
    });

    it('refuses letters that are no currency code', async () => {
      const refused = await make({ name: 'Trip', currency: 'U$D' });
      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toContain('currency');
      expect(await labels()).toEqual([]);
    });

    it('refuses to choose one for a profile that never did, an empty one too', async () => {
      for (const currency of ['USD', 'RMB']) {
        const refused = await make({ name: 'Trip', currency });
        expect(refused.isError).toBe(true);
        expect(refused.content[0].text).toBe(refusal('EUR'));
      }
      expect(await labels()).toEqual([]);
      expect(await counted()).toBeNull();
    });

    it('counts such a profile in euros, and leaves the choice to its owner', async () => {
      unwrap(await make({ name: 'Everyday' }));
      expect(unwrap(await make({ name: 'Savings', currency: 'eur' })).currency).toBe('EUR');
      expect(await labels()).toEqual(['Everyday EUR', 'Savings EUR']);
      expect(await counted()).toBeNull();
    });

    it('makes one currency of calls at once, whichever comes first', async () => {
      const answers = await Promise.all(
        [
          { name: 'Dollars', currency: 'USD' },
          { name: 'Everyday' },
          { name: 'Francs', currency: 'CHF' },
          { name: 'Cash' },
        ].map(make)
      );
      expect(answers.map((answer) => answer.isError === true)).toEqual([true, false, true, false]);
      expect((await labels()).sort()).toEqual(['Cash EUR', 'Everyday EUR']);
    });
  });

  it('create_account takes a credit card, as the Accounts form does', async () => {
    const card = unwrap(
      await call('create_account', { name: 'Visa', type: 'credit', currency: 'EUR' })
    );
    const stored = await env.DB.prepare('SELECT type FROM accounts WHERE id = ?')
      .bind(card.id)
      .first<{ type: string }>();
    expect(stored?.type).toBe('credit');
  });

  it('create_account offers the types the app has, and names only those', async () => {
    const res = await SELF.fetch('https://api.example.com/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const tools = ((await res.json()) as any).result.tools as any[];
    const tool = tools.find((t) => t.name === 'create_account');
    const type = tool.inputSchema.properties.type;
    expect(type.enum).toEqual([...ACCOUNT_TYPES]);
    // Each says what every type is, "giro (a current account)", and names no other.
    for (const said of [tool.description, type.description] as string[]) {
      expect([...said.matchAll(/(\w+) \(/g)].map((match) => match[1])).toEqual([...ACCOUNT_TYPES]);
    }
  });

  it('create_transactions attaches rows to the named account', async () => {
    const account = unwrap(await call('create_account', { name: 'Current', currency: 'EUR' }));
    unwrap(
      await call('create_transactions', {
        transactions: [
          {
            date: '2026-03-05',
            description: 'Linked',
            amount: -5,
            type: 'expense',
            accountName: 'Current',
          },
        ],
      })
    );
    const row = await env.DB.prepare(
      "SELECT account_id FROM transactions WHERE profile_id = ? AND description = 'Linked'"
    )
      .bind(PROFILE_ID)
      .first<{ account_id: number | null }>();
    expect(row?.account_id).toBe(account.id);
  });

  it('create_transactions refuses an account that is not there, and adds nothing', async () => {
    unwrap(await call('create_account', { name: 'Wallet', currency: 'EUR' }));
    const row = (accountName: string, description: string) => ({
      date: '2026-03-06',
      description,
      amount: -5,
      type: 'expense',
      accountName,
    });

    const result = await call('create_transactions', {
      transactions: [row('wallet ', 'Known'), row('Revolut', 'Unknown'), row('N26', 'Other')],
    });

    expect(result.isError).toBe(true);
    const said: string = result.content[0].text;
    expect(said).toContain('This profile has no account named "Revolut" or "N26".');
    expect(said).toContain('"Wallet"');
    expect(said).toContain('create_account');
    const count = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ?'
    )
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('categorize_transactions updates only the named ids in this profile', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96020, 'Books', 'expense', ?)"
    )
      .bind(PROFILE_ID)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, date, description, amount, type, currency, profile_id, category_id, filed_by, filed_category_id, filed_at) VALUES (96001, '2026-03-01', 'Book', -12.5, 'expense', 'EUR', ?, 96020, 'keyword', 96020, '2026-03-01T09:00:00.000Z')"
    )
      .bind(PROFILE_ID)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, date, description, amount, type, currency, profile_id) VALUES (96002, '2026-03-02', 'Coffee', -3.2, 'expense', 'EUR', ?)"
    )
      .bind(PROFILE_ID)
      .run();

    const out = unwrap(
      await call('categorize_transactions', { transactionIds: [96001], categoryId: 96020 })
    );
    expect(out.updated).toBe(1);

    const book = await env.DB.prepare(
      'SELECT category_id, filed_by, filed_category_id FROM transactions WHERE id = 96001'
    ).first<{
      category_id: number | null;
      filed_by: string | null;
      filed_category_id: number | null;
    }>();
    const coffee = await env.DB.prepare(
      'SELECT category_id FROM transactions WHERE id = 96002'
    ).first<{ category_id: number | null }>();
    expect(book?.category_id).toBe(96020);
    // The app had filed it there; the person's agent named the category, so it is theirs now.
    expect(book).toMatchObject({ filed_by: null, filed_category_id: null });
    expect(coffee?.category_id).toBeNull();
  });

  it('categorize_transactions stops a remembered word it files a row against', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96030, 'Eating out', 'expense', ?)"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96031, 'Fun', 'expense', ?)"
      ).bind(PROFILE_ID),
      env.DB.prepare(
        `INSERT INTO category_mappings (id, profile_id, pattern, category_id, confidence, match, direction)
         VALUES (96032, ?, 'konoba', 96030, 1, 'word', 'expense')`
      ).bind(PROFILE_ID),
      env.DB.prepare(
        "INSERT INTO transactions (id, date, description, amount, type, currency, profile_id, category_id) VALUES (96033, '2026-03-03', 'KONOBA VINO', -9.5, 'expense', 'EUR', ?, 96030)"
      ).bind(PROFILE_ID),
    ]);
    unwrap(await call('categorize_transactions', { transactionIds: [96033], categoryId: 96031 }));
    const word = await env.DB.prepare(
      'SELECT stopped_by, stopped_category_id FROM category_mappings WHERE id = 96032'
    ).first();
    expect(word).toEqual({ stopped_by: 'Konoba Vino', stopped_category_id: 96031 });
  });

  it('categorize_transactions refuses a category from another profile', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, email, password_hash, auth_provider, email_verified, token_version, plan) VALUES (9699, 'o@example.com', 'pbkdf2$100000$x$y', 'password', 1, 1, 'advanced')"
    ).run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO profiles (id, name, user_id) VALUES (9699, 'Other', 9699)"
    ).run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96999, 'Foreign', 'expense', 9699)"
    ).run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, date, description, amount, type, currency, profile_id) VALUES (96003, '2026-03-01', 'x', -1, 'expense', 'EUR', ?)"
    )
      .bind(PROFILE_ID)
      .run();

    const result = await call('categorize_transactions', {
      transactionIds: [96003],
      categoryId: 96999,
    });
    expect(result.isError).toBe(true);
    const row = await env.DB.prepare(
      'SELECT category_id FROM transactions WHERE id = 96003'
    ).first<{ category_id: number | null }>();
    expect(row?.category_id).toBeNull();
  });

  it('upsert_budget creates then updates in place', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96021, 'Food', 'expense', ?)"
    )
      .bind(PROFILE_ID)
      .run();
    const created = unwrap(
      await call('upsert_budget', { categoryId: 96021, amount: 300, startDate: '2026-03-01' })
    );
    expect(created.created).toBe(true);

    const updated = unwrap(
      await call('upsert_budget', { categoryId: 96021, amount: 350, startDate: '2026-03-01' })
    );
    expect(updated.created).toBe(false);
    expect(updated.id).toBe(created.id);

    const row = await env.DB.prepare('SELECT amount FROM budgets WHERE id = ?')
      .bind(created.id)
      .first<{ amount: number }>();
    expect(row?.amount).toBe(350);
  });

  // The tool took any positive number and any date-shaped text, so it stored 12.345 and
  // 2026-02-30, refused a budget of zero, and answered another profile's category with a 403
  // where the app answers a 400 at the category. It runs the app's checks now.
  it('upsert_budget checks a budget as the app does', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96021, 'Food', 'expense', ?)"
    )
      .bind(PROFILE_ID)
      .run();
    const refused = async (args: Record<string, unknown>): Promise<string> => {
      const result = await call('upsert_budget', args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      return result.content[0].text;
    };
    const food = { categoryId: 96021, startDate: '2026-03-01' };

    expect(await refused({ ...food, amount: 12.345 })).toBe(BUDGET_MESSAGES.amountCents);
    expect(await refused({ ...food, amount: -5 })).toBe(BUDGET_MESSAGES.amountNegative);
    expect(await refused({ ...food, amount: 10, startDate: '2026-02-30' })).toBe(
      BUDGET_MESSAGES.startDate
    );
    expect(await refused({ ...food, categoryId: 96099, amount: 10 })).toBe(
      BUDGET_MESSAGES.category
    );
    const stored = await env.DB.prepare('SELECT COUNT(*) AS n FROM budgets WHERE profile_id = ?')
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(stored?.n).toBe(0);

    expect(unwrap(await call('upsert_budget', { ...food, amount: 0 }))).toMatchObject({
      created: true,
      amount: 0,
    });
  });

  // Its month is the start date's month: a budget that starts on the 15th is March's budget, and
  // setting March's again changes it. Matched on the exact date, a second budget was added.
  it('upsert_budget changes the budget its month has, whatever day that one starts', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96021, 'Food', 'expense', ?)"
    )
      .bind(PROFILE_ID)
      .run();
    const created = unwrap(
      await call('upsert_budget', { categoryId: 96021, amount: 300, startDate: '2026-03-15' })
    );
    const updated = unwrap(
      await call('upsert_budget', { categoryId: 96021, amount: 350, startDate: '2026-03-01' })
    );
    expect(updated).toMatchObject({ id: created.id, created: false, amount: 350 });
    const march = await env.DB.prepare(
      "SELECT id, amount, start_date FROM budgets WHERE profile_id = ? AND start_date >= '2026-03-01' AND start_date < '2026-04-01'"
    )
      .bind(PROFILE_ID)
      .all();
    expect(march.results).toEqual([{ id: created.id, amount: 350, start_date: '2026-03-15' }]);
  });

  // Two rows for one month: the Budgets page shows the one saved last (the later created_at, then
  // the higher id), and Allocate changes that one. The tool changed the first.
  it('upsert_budget changes the row of the month saved last, the one the Budgets page shows', async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO categories (id, name, type, profile_id) VALUES (96021, 'Food', 'expense', ?)"
    )
      .bind(PROFILE_ID)
      .run();
    const ids: number[] = [];
    for (const amount of [200, 250]) {
      const res = await env.DB.prepare(
        "INSERT INTO budgets (profile_id, category_id, amount, period, start_date, created_at) VALUES (?, 96021, ?, 'monthly', '2026-03-01', '2026-03-02 10:00:00')"
      )
        .bind(PROFILE_ID, amount)
        .run();
      ids.push(Number(res.meta.last_row_id));
    }
    const updated = unwrap(
      await call('upsert_budget', { categoryId: 96021, amount: 350, startDate: '2026-03-01' })
    );
    expect(updated).toMatchObject({ id: ids[1], created: false, amount: 350 });
  });

  it('upsert_tag_rule creates the tag if it does not exist', async () => {
    const out = unwrap(
      await call('upsert_tag_rule', {
        tagName: 'subscriptions',
        name: 'Streaming services',
        criteria: { descriptionContains: ['netflix', 'spotify'] },
      })
    );
    expect(out.tagId).toBeGreaterThan(0);
    const rule = await env.DB.prepare('SELECT name, criteria FROM tag_rules WHERE id = ?')
      .bind(out.ruleId)
      .first<{ name: string; criteria: string }>();
    expect(rule?.name).toBe('Streaming services');
    expect(JSON.parse(rule!.criteria).descriptionContains).toContain('netflix');
  });

  // It wrote tags past the tag rules: a padded name was a second tag, a new one took no colour
  // from the palette, and a name of 100 characters was stored where the Tags page stops at 50.
  it('upsert_tag_rule finds a tag in any case or padding, and creates one by the tag rules', async () => {
    await env.DB.prepare('DELETE FROM tags WHERE profile_id = ?').bind(PROFILE_ID).run();
    const travel = { descriptionContains: ['rail'] };

    const first = unwrap(
      await call('upsert_tag_rule', { tagName: 'Travel', name: 'Trains', criteria: travel })
    );
    const twin = unwrap(
      await call('upsert_tag_rule', { tagName: '  travel ', name: 'Planes', criteria: travel })
    );

    expect(twin.tagId).toBe(first.tagId);
    const tags = await env.DB.prepare('SELECT name, color FROM tags WHERE profile_id = ?')
      .bind(PROFILE_ID)
      .all();
    expect(tags.results).toEqual([{ name: 'Travel', color: defaultTagColor(0) }]);

    const long = await call('upsert_tag_rule', {
      tagName: 'Weekend trips to the seaside and the mountains in summer',
      name: 'Long',
      criteria: travel,
    });
    expect(long.isError).toBe(true);
    expect(long.content[0].text).toBe(TAG_MESSAGES.nameLength);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM tags WHERE profile_id = ?')
      .bind(PROFILE_ID)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it('every write tool refuses a read-only token', async () => {
    for (const name of [
      'create_transactions',
      'create_account',
      'categorize_transactions',
      'upsert_tag_rule',
      'upsert_budget',
    ]) {
      const result = await call(name, {}, readOnly);
      expect(result.isError, `${name} accepted a read-only token`).toBe(true);
      expect(result.content[0].text).toContain('write');
    }
  });
});
