import { ACCOUNT_MESSAGES, importedAccountTypeError } from '../../accountSchema';
import { BANK_IMPORT_RULES_SCHEMA } from '../../bankImport/rulesSpec';
import { freshImportTypes } from '../../importCategoryTypes';
import { IMPORT_PLAN } from '../../importPlan.messages';
import { IMPORT_UPLOAD_MESSAGES } from '../../importUpload.messages';
import { IMPORT_SOURCE_MESSAGES } from '../../importSourceSchema.messages';
import { addCategory, balanceOf, expectMoney, listTransactions, rowsOf } from '../helpers';
import { SHEETS } from '../outbound';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';

/** Columns of the sheet the scenarios import, as the mapping step numbers them. */
const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };

/** A statement as the mapping step hands it on: the header is gone, the cells are text. */
const STATEMENT = [
  ['2026-03-01', 'Salary', '2500', 'Salary', 'Everyday', 'income'],
  ['2026-03-02', 'Groceries', '-45.50', 'Food', 'Everyday', 'expense'],
  ['2026-03-03', 'Cinema', '-12', 'Fun', 'Everyday', 'expense'],
  ['2026-03-04', 'To savings', '100', 'Savings', 'Everyday', 'transfer'],
];

/** The body the Import page's execute step posts (features/import/importFlow.ts). */
function executeBody(fields: Record<string, unknown> = {}) {
  return {
    rows: STATEMENT,
    mapping: MAPPING,
    categoryTypes: { Salary: 'income', Fun: 'expense', Savings: 'account' },
    accountTypes: { Savings: 'savings' },
    accountBalances: { Savings: '200' },
    accountBalanceDates: { Savings: '2026-03-01' },
    defaultCurrency: 'EUR',
    ...fields,
  };
}

async function execute(api: ContractApi, expect: Expect, fields: Record<string, unknown> = {}) {
  const reply = await api.post('/api/import/execute', executeBody(fields));
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

async function importLogs(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/import-logs');
  expectOk(expect, reply, 'GET /api/import-logs');
  return reply.body as Json[];
}

async function accountNamed(api: ContractApi, expect: Expect, name: string): Promise<Json> {
  const reply = await api.get('/api/accounts');
  expectOk(expect, reply, 'GET /api/accounts');
  return (reply.body as Json[]).find((a) => a.name === name);
}

async function categoryNames(api: ContractApi, expect: Expect): Promise<string[]> {
  const reply = await api.get('/api/categories');
  expectOk(expect, reply, 'GET /api/categories');
  return (reply.body as Json[]).map((c) => c.name as string);
}

export const imports = [
  scenario(
    "a new profile's import files each row under a category of its own type",
    async (api, expect) => {
      // A new profile starts with the default categories, Gifts and Investments among its income
      // ones, and Groceries among its expense ones.
      const made = await api.post('/api/profiles', { name: 'Household' });
      expectOk(expect, made, 'POST /api/profiles');
      const house = api.as(made.body.id as number);
      const categoriesOf = async () => {
        const reply = await house.get('/api/categories');
        expectOk(expect, reply, 'GET /api/categories');
        return reply.body as Json[];
      };
      const before = await categoriesOf();
      const income = (name: string) => before.find((c) => c.name === name && c.type === 'income');
      expect(income('Gifts')).toBeDefined();
      expect(income('Investments')).toBeDefined();
      const groceries = before.find((c) => c.name === 'Groceries' && c.type === 'expense');
      expect(groceries).toBeDefined();

      const body = {
        rows: [
          ['2026-07-01', 'Birthday present', '-50', 'Gifts'],
          ['2026-07-02', 'ETF top-up', '-200', 'Investments'],
          ['2026-07-03', 'From grandma', '30', 'Gifts'],
          ['2026-07-04', 'Market', '-10', 'Groceries'],
          // Money back under an expense category is that category's: no income Groceries.
          ['2026-07-05', 'Market refund', '4', 'Groceries'],
        ],
        mapping: { date: 0, description: 1, amount: 2, category: 3 },
        defaultCurrency: 'EUR',
      };
      const preview = await house.post('/api/import/execute', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute (preview)');
      expect([...preview.body.new_categories].sort()).toEqual(['Gifts', 'Investments']);

      const ran = await house.post('/api/import/execute', {
        ...body,
        approvedCategories: ['Gifts', 'Investments'],
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 5, categories_created: 2 });

      const after = await categoriesOf();
      const rows = await listTransactions(house, expect);
      const filed = Object.fromEntries(
        rows.map((row) => {
          const category = after.find((c) => c.id === row.category_id);
          return [row.description, `${row.type} in ${category?.type} ${category?.name}`];
        })
      );
      expect(filed).toEqual({
        'Birthday present': 'expense in expense Gifts',
        'ETF top-up': 'expense in expense Investments',
        'From grandma': 'income in income Gifts',
        Market: 'expense in expense Groceries',
        'Market refund': 'income in expense Groceries',
      });
      // The expense Gifts takes the kind its name suggests, as any new expense category does.
      expect(after.find((c) => c.name === 'Gifts' && c.type === 'expense')).toMatchObject({
        kind: 'gifts',
      });
      expect(after.filter((c) => c.name === 'Groceries')).toHaveLength(1);
    }
  ),

  scenario(
    'a present under Gifts gets an expense category, though Map columns types Gifts as Income',
    async (api, expect) => {
      // Map columns types a name the profile has only as an income category as Income
      // (shared/importCategoryTypes.ts), so a new profile's Gifts arrives typed Income though
      // nobody chose it. The present bought is still spending: it gets an expense Gifts.
      const made = await api.post('/api/profiles', { name: 'Household' });
      expectOk(expect, made, 'POST /api/profiles');
      const house = api.as(made.body.id as number);
      const categoriesOf = async () => {
        const reply = await house.get('/api/categories');
        expectOk(expect, reply, 'GET /api/categories');
        return reply.body as Json[];
      };
      const rows = [
        ['2026-12-01', 'Birthday present', '30', 'Gifts', 'Expense'],
        ['2026-12-02', 'From grandma', '50', 'Gifts', 'Income'],
      ];
      const mapping = { date: 0, description: 1, amount: 2, category: 3, type: 4 };
      const categoryTypes = freshImportTypes(rows, mapping, {
        categories: (await categoriesOf()).map((c) => ({ name: c.name, type: c.type })),
      });
      expect(categoryTypes).toEqual({ Gifts: 'income' });
      const body = { rows, mapping, categoryTypes, defaultCurrency: 'EUR' };

      const preview = await house.post('/api/import/execute', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute (preview)');
      expect(preview.body.new_categories).toEqual(['Gifts']);

      const ran = await house.post('/api/import/execute', {
        ...body,
        approvedCategories: ['Gifts'],
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 2, categories_created: 1 });

      const after = await categoriesOf();
      const filed = Object.fromEntries(
        (await listTransactions(house, expect)).map((row) => {
          const category = after.find((c) => c.id === row.category_id);
          return [row.description, `${row.type} in ${category?.type} ${category?.name}`];
        })
      );
      expect(filed).toEqual({
        'Birthday present': 'expense in expense Gifts',
        'From grandma': 'income in income Gifts',
      });
    }
  ),

  scenario(
    'with no Type column, a present of -30 under Gifts is an expense, though Gifts is typed Income',
    async (api, expect) => {
      // The sign says which way the money went when no Type column says otherwise. The type Map
      // columns gives Gifts by default won over it, and the present came in as income of 30.
      const made = await api.post('/api/profiles', { name: 'Household' });
      expectOk(expect, made, 'POST /api/profiles');
      const house = api.as(made.body.id as number);
      const categoriesOf = async () => {
        const reply = await house.get('/api/categories');
        expectOk(expect, reply, 'GET /api/categories');
        return reply.body as Json[];
      };
      const rows = [
        ['2026-12-01', 'Birthday present', '-30', 'Gifts'],
        ['2026-12-02', 'From grandma', '50', 'Gifts'],
      ];
      const mapping = { date: 0, description: 1, amount: 2, category: 3 };
      const categoryTypes = freshImportTypes(rows, mapping, {
        categories: (await categoriesOf()).map((c) => ({ name: c.name, type: c.type })),
      });
      expect(categoryTypes).toEqual({ Gifts: 'income' });
      const body = { rows, mapping, categoryTypes, defaultCurrency: 'EUR' };

      const preview = await house.post('/api/import/execute', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute (preview)');
      expect(preview.body.new_categories).toEqual(['Gifts']);

      const ran = await house.post('/api/import/execute', {
        ...body,
        approvedCategories: ['Gifts'],
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 2, categories_created: 1 });

      const after = await categoriesOf();
      const filed = Object.fromEntries(
        (await listTransactions(house, expect)).map((row) => {
          const category = after.find((c) => c.id === row.category_id);
          return [
            row.description,
            `${row.type} of ${Number(row.amount)} in ${category?.type} ${category?.name}`,
          ];
        })
      );
      expect(filed).toEqual({
        'Birthday present': 'expense of 30 in expense Gifts',
        'From grandma': 'income of 50 in income Gifts',
      });
    }
  ),

  scenario(
    'a Category type the person picked counts as their choice, and one they left stays a default',
    async (api, expect) => {
      // Map columns types Gifts and Investments Income by default on a new profile. The person
      // picks Income for Gifts by hand: the present bought files under income Gifts, as it would
      // with the rule set setting Gifts to Income, while the untouched Investments still gets an
      // expense category for its fee.
      const made = await api.post('/api/profiles', { name: 'Household' });
      expectOk(expect, made, 'POST /api/profiles');
      const house = api.as(made.body.id as number);
      const categoriesOf = async () => {
        const reply = await house.get('/api/categories');
        expectOk(expect, reply, 'GET /api/categories');
        return reply.body as Json[];
      };
      const rows = [
        ['2026-11-03', 'Present for a friend', '25', 'Gifts', 'Expense'],
        ['2026-11-04', 'Birthday money', '40', 'Gifts', 'Income'],
        ['2026-11-05', 'Fund fee', '3', 'Investments', 'Expense'],
      ];
      const mapping = { date: 0, description: 1, amount: 2, category: 3, type: 4 };
      const categoryTypes = freshImportTypes(rows, mapping, {
        categories: (await categoriesOf()).map((c) => ({ name: c.name, type: c.type })),
      });
      expect(categoryTypes).toEqual({ Gifts: 'income', Investments: 'income' });
      const body = {
        rows,
        mapping,
        categoryTypes,
        pickedCategoryTypes: ['Gifts'],
        defaultCurrency: 'EUR',
      };

      const preview = await house.post('/api/import/execute', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute (preview)');
      expect(preview.body.new_categories).toEqual(['Investments']);

      const ran = await house.post('/api/import/execute', {
        ...body,
        approvedCategories: ['Investments'],
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 3, categories_created: 1 });

      const after = await categoriesOf();
      const filed = Object.fromEntries(
        (await listTransactions(house, expect)).map((row) => {
          const category = after.find((c) => c.id === row.category_id);
          return [row.description, `${row.type} in ${category?.type} ${category?.name}`];
        })
      );
      expect(filed).toEqual({
        'Present for a friend': 'expense in income Gifts',
        'Birthday money': 'income in income Gifts',
        'Fund fee': 'expense in expense Investments',
      });
      expect(after.filter((c) => c.name === 'Gifts')).toHaveLength(1);
    }
  ),

  scenario(
    'the preview names expense rows that would file under an income category',
    async (api, expect) => {
      // "Interest" is an income word, so Map columns types it Income, and the interest a card
      // charged would go into an income category the import makes.
      await account(api, expect, 'Everyday', 1000);
      const rows = [
        ['2026-11-30', 'Card interest', '-4.20', 'Interest', 'Everyday', 'expense'],
        ['2026-12-01', 'Market', '-20', 'Food', 'Everyday', 'expense'],
      ];
      const categoryTypes = freshImportTypes(rows, MAPPING, { accounts: ['Everyday'] });
      expect(categoryTypes).toMatchObject({ Interest: 'income', Food: 'expense' });
      const preview = await api.post('/api/import/execute', {
        rows,
        mapping: MAPPING,
        categoryTypes,
        defaultCurrency: 'EUR',
        dry_run: true,
      });
      expectOk(expect, preview, 'POST /api/import/execute (preview)');
      expect(
        (preview.body.issues as Json[]).find((i) => i.kind === 'expense_in_income_category')
      ).toMatchObject({ group: 'notes', rows: [0], names: ['Interest'] });
    }
  ),

  scenario('an import previews what it would create, and writes nothing', async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    await addCategory(api, expect, 'Food');

    const preview = await execute(api, expect, { dry_run: true });
    expect(preview).toMatchObject({
      dry_run: true,
      imported: 4,
      skipped: 0,
      duplicates: 0,
      accounts_created: 0,
      categories_created: 0,
      created_accounts: [],
      created_categories: [],
    });
    expect([...preview.new_categories].sort()).toEqual(['Fun', 'Salary']);
    // The transfer's destination is an account the run would create, not one already there.
    expect(preview.new_accounts).toEqual(['Savings']);

    expect(await listTransactions(api, expect)).toEqual([]);
    expect(await accountNamed(api, expect, 'Savings')).toBeUndefined();
    const names = await categoryNames(api, expect);
    expect(names).toContain('Food');
    expect(names).not.toContain('Fun');
    expect(names).not.toContain('Salary');
  }),

  scenario(
    'an import creates the accounts and categories its rows name, and moves the balances',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      const food = await addCategory(api, expect, 'Food');

      // The run, with the categories the preview offered confirmed.
      const ran = await execute(api, expect, {
        importId: 'contract-import-1',
        approvedCategories: ['Salary', 'Fun'],
      });
      expect(ran).toMatchObject({
        imported: 4,
        skipped: 0,
        duplicates: 0,
        accounts_created: 1,
        categories_created: 2,
        // As the sheet spells it: the import log and the page's summary list these names.
        created_accounts: ['Savings'],
      });
      expect([...ran.created_categories].sort()).toEqual(['Fun', 'Salary']);

      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(4);
      const byDescription = Object.fromEntries(rows.map((r) => [r.description, r]));
      expect(byDescription.Salary).toMatchObject({ type: 'income', account_id: everyday });
      expect(byDescription.Groceries).toMatchObject({
        type: 'expense',
        category_id: food,
        account_id: everyday,
        date: '2026-03-02',
      });
      expectMoney(expect, byDescription.Groceries.amount, 45.5, 'groceries');
      const savings = await accountNamed(api, expect, 'Savings');
      expect(savings).toMatchObject({ type: 'savings', currency: 'EUR' });
      expect(byDescription['To savings']).toMatchObject({
        type: 'transfer',
        account_id: everyday,
        transfer_account_id: savings.id,
      });
      // 1,000 + 2,500 - 45.50 - 12 - 100, and the new account's 200 + 100.
      expectMoney(expect, await balanceOf(api, expect, everyday), 3342.5, 'Everyday');
      expectMoney(expect, await balanceOf(api, expect, savings.id), 300, 'Savings');
      const names = await categoryNames(api, expect);
      expect(names).toEqual(expect.arrayContaining(['Food', 'Fun', 'Salary']));
    }
  ),

  scenario(
    'a category an import creates takes the kind its name suggests, when it is an expense',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await execute(api, expect, {
        importId: 'contract-import-kinds',
        rows: [
          ['2026-03-01', 'Pay', '2500', 'Salary', 'Everyday', 'income'],
          ['2026-03-02', 'Pizza', '-18', 'Restaurant', 'Everyday', 'expense'],
          ['2026-03-03', 'Card fee', '-2', 'Bank Fees', 'Everyday', 'expense'],
          ['2026-03-04', 'Vet', '-60', 'Pets', 'Everyday', 'expense'],
          // Where the bank import files what no rule knows: no kind, so needed until the person
          // says otherwise (review M1).
          ['2026-03-05', 'Landlord', '-650', 'Other', 'Everyday', 'expense'],
        ],
        categoryTypes: {
          Salary: 'income',
          Restaurant: 'expense',
          'Bank Fees': 'expense',
          Pets: 'expense',
          Other: 'expense',
        },
        accountTypes: {},
        accountBalances: {},
        accountBalanceDates: {},
        approvedCategories: ['Salary', 'Restaurant', 'Bank Fees', 'Pets', 'Other'],
      });
      const reply = await api.get('/api/categories');
      expectOk(expect, reply, 'GET /api/categories');
      const kinds = Object.fromEntries(
        (reply.body as Json[]).map((row) => [row.name, [row.kind, row.essential]])
      );
      expect(kinds).toEqual({
        Salary: [null, null],
        Restaurant: ['eating_out', null],
        'Bank Fees': ['taxes', null],
        Pets: [null, null],
        Other: [null, null],
      });
    }
  ),

  scenario(
    'an import refuses an account type the app does not have, and writes nothing',
    async (api, expect) => {
      // The Import page offers the app's types; a client that sends another one is told which, at
      // the account, before anything is written. Stored, one unknown type used to fail the app's
      // whole account list.
      await account(api, expect, 'Everyday', 1000);
      for (const dry_run of [true, false]) {
        const reply = await api.post(
          '/api/import/execute',
          executeBody({ accountTypes: { Savings: 'sock_drawer' }, dry_run })
        );
        expect(reply.status, `dry_run ${dry_run}`).toBe(422);
        expect(reply.body.error).toBe(importedAccountTypeError('Savings'));
        expect(reply.body.validation_errors).toContainEqual({
          field: 'accountTypes.Savings',
          reason: ACCOUNT_MESSAGES.type,
        });
      }
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await accountNamed(api, expect, 'Savings')).toBeUndefined();
    }
  ),

  scenario(
    'an import refuses a starting balance it cannot read, and writes nothing',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      for (const dry_run of [true, false]) {
        const reply = await api.post(
          '/api/import/execute',
          executeBody({ accountBalances: { Savings: 'a little' }, dry_run })
        );
        expect(reply.status, `dry_run ${dry_run}`).toBe(422);
        // The Worker counts them all, and the browser names the first.
        expect(reply.body.error).toBe(
          api.runtime === 'worker'
            ? IMPORT_PLAN.balances
            : IMPORT_PLAN.balanceOf({ name: 'Savings' })
        );
        expect(reply.body.validation_errors).toContainEqual({
          field: 'accountBalances.Savings',
          reason: IMPORT_PLAN.balance,
        });
      }
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await accountNamed(api, expect, 'Savings')).toBeUndefined();
    }
  ),

  scenario(
    'an import reads an account type as the Accounts form does, and makes no type a giro',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      // A type v4 renamed is the type that replaced it, whatever its case.
      await execute(api, expect, { accountTypes: { Savings: ' Checking ' } });
      expect(await accountNamed(api, expect, 'Savings')).toMatchObject({ type: 'giro' });

      // No type for the account at all: the import makes it a giro account.
      await execute(api, expect, {
        rows: [['2026-03-05', 'To pocket', '20', 'Pocket', 'Everyday', 'transfer']],
        categoryTypes: { Pocket: 'account' },
        accountTypes: {},
        accountBalances: {},
        accountBalanceDates: {},
      });
      expect(await accountNamed(api, expect, 'Pocket')).toMatchObject({ type: 'giro' });
    }
  ),

  scenario('an import takes a credit card, as the Accounts form does', async (api, expect) => {
    // The Import page's mapping step offers Credit Card, and the import writes it as chosen.
    await account(api, expect, 'Everyday', 1000);
    await execute(api, expect, {
      rows: [['2026-03-05', 'Card bill', '20', 'Visa', 'Everyday', 'transfer']],
      categoryTypes: { Visa: 'account' },
      accountTypes: { Visa: 'credit' },
      accountBalances: {},
      accountBalanceDates: {},
    });
    expect(await accountNamed(api, expect, 'Visa')).toMatchObject({ type: 'credit' });
  }),

  scenario(
    'an account nobody has used takes the start date the import gives it, in any case',
    async (api, expect) => {
      // Accounts the profile has, with no starting balance and no transactions yet. The Worker read
      // a date only under the exact name the balance was given under, and neither runtime wrote a
      // date that came with no other balance: the account kept the start date it had.
      for (const name of ['Everyday', 'Pocket', 'Jar']) await account(api, expect, name, 0);
      // An account with a starting balance of its own keeps its start.
      await account(api, expect, 'Held', 100);
      const names = ['Everyday', 'Pocket', 'Jar', 'Held'];
      await execute(api, expect, {
        rows: names.map((name) => ['2026-03-05', 'Coffee', '-3', 'Food', name, 'expense']),
        categoryTypes: {
          Food: 'expense',
          Everyday: 'account',
          Pocket: 'account',
          Jar: 'account',
          Held: 'account',
        },
        accountTypes: {},
        accountBalances: { Everyday: '500', pocket: '200' },
        accountBalanceDates: {
          everyday: '2026-01-31',
          Pocket: '2026-02-28',
          ' JAR ': '2026-03-01',
          Held: '2026-03-01',
        },
      });
      const starts: Record<string, unknown> = {};
      for (const name of names) {
        const found = await accountNamed(api, expect, name);
        starts[name] = [Number(found.starting_balance), found.starting_date];
      }
      expect(starts).toEqual({
        Everyday: [500, '2026-01-31'],
        Pocket: [200, '2026-02-28'],
        Jar: [0, '2026-03-01'],
        Held: [100, null],
      });
    }
  ),

  scenario(
    'an account an import starts with no date given starts the day before its first row',
    async (api, expect) => {
      // Dated on the import day, a starting balance came after the rows it comes before (owner
      // decision 6, 13 Dec 2026). An account the import creates and an unused one it gives a
      // balance both start the day before their first row; a date given still wins.
      await account(api, expect, 'Everyday', 1000);
      await account(api, expect, 'Spare', 0);
      await execute(api, expect, {
        rows: [
          ['2026-08-19', 'To pocket', '20', 'Pocket', 'Everyday', 'transfer'],
          ['2026-08-14', 'To pocket', '30', 'Pocket', 'Everyday', 'transfer'],
          ['2026-08-16', 'To jar', '10', 'Jar', 'Everyday', 'transfer'],
          ['2026-08-17', 'Bakery', '-4', 'Food', 'Spare', 'expense'],
        ],
        categoryTypes: {
          Pocket: 'account',
          Jar: 'account',
          Food: 'expense',
          Everyday: 'account',
          Spare: 'account',
        },
        accountTypes: {},
        accountBalances: { Pocket: '50', Spare: '75' },
        accountBalanceDates: { Jar: '2026-07-31' },
      });
      const starts: Record<string, unknown> = {};
      for (const name of ['Pocket', 'Jar', 'Spare', 'Everyday']) {
        const found = await accountNamed(api, expect, name);
        starts[name] = [Number(found.starting_balance), found.starting_date];
      }
      expect(starts).toEqual({
        Pocket: [50, '2026-08-13'],
        Jar: [0, '2026-07-31'],
        Spare: [75, '2026-08-16'],
        // In use before the import, with nothing given for it: it keeps its own start.
        Everyday: [1000, null],
      });
    }
  ),

  scenario(
    'an import log keeps the bank formats its session read, and drops any the app does not read',
    async (api, expect) => {
      const sent = [
        ['contract-formats-two', ['dkb', ' Sparkasse ', 'dkb'], 'dkb,sparkasse'],
        ['contract-formats-text', 'erste, PBZ', 'erste,pbz'],
        ['contract-formats-unknown', ['mybank'], null],
        ['contract-formats-none', undefined, null],
      ] as const;
      for (const [importId, formats, stored] of sent) {
        const reply = await api.post('/api/import-logs', {
          import_id: importId,
          source: 'statements',
          imported: 2,
          ...(formats === undefined ? {} : { bank_formats: formats }),
        });
        expectOk(expect, reply, `POST the log ${importId}`);
        expect(reply.body.bank_formats, importId).toBe(stored);
      }
      const listed = await rowsOf(api, expect, '/api/import-logs');
      expect(Object.fromEntries(listed.map((log) => [log.import_id, log.bank_formats]))).toEqual(
        Object.fromEntries(sent.map(([importId, , stored]) => [importId, stored]))
      );
    }
  ),

  scenario(
    'a statement imported twice is imported once, and undoing its log takes it back out',
    async (api, expect) => {
      const everyday = await account(api, expect, 'Everyday', 1000);
      await addCategory(api, expect, 'Food');
      await execute(api, expect, {
        importId: 'contract-import-1',
        approvedCategories: ['Salary', 'Fun'],
      });
      const savings = await accountNamed(api, expect, 'Savings');

      // The same statement again, as a new import: every row is already there.
      const again = await execute(api, expect, { importId: 'contract-import-2' });
      expect(again).toMatchObject({ imported: 0, duplicates: 4 });
      expect(await listTransactions(api, expect)).toHaveLength(4);

      // The page records the session, and the history lists it.
      const logged = await api.post('/api/import-logs', {
        import_id: 'contract-import-1',
        source: 'statement.csv',
        imported: 4,
        duplicates_skipped: 0,
        accounts_created: 1,
        categories_created: 2,
        details: JSON.stringify({ mode: 'all', created_accounts: ['Savings'] }),
      });
      expectOk(expect, logged, 'POST /api/import-logs');
      expect(logged.status).toBe(201);
      expect(logged.body).toMatchObject({
        id: expect.any(Number),
        import_id: 'contract-import-1',
        source: 'statement.csv',
        imported: 4,
        categories_created: 2,
      });
      const log = logged.body.id as number;
      expect(await importLogs(api, expect)).toEqual([
        expect.objectContaining({ id: log, source: 'statement.csv', accounts_created: 1 }),
      ]);

      // Another profile can neither see nor undo it.
      expect(await importLogs(api.other, expect)).toEqual([]);
      expect((await api.other.delete(`/api/import-logs/${log}`)).status).toBe(404);
      expect(await importLogs(api, expect)).toHaveLength(1);

      // Undo: the import's transactions go, and the balances with them.
      const undone = await api.delete(`/api/import-logs/${log}`);
      expectOk(expect, undone, 'DELETE /api/import-logs/:id');
      expect(undone.body).toEqual({ deleted: 4, import_id: 'contract-import-1' });
      expect(await listTransactions(api, expect)).toEqual([]);
      expect(await importLogs(api, expect)).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 1000, 'Everyday');
      expectMoney(expect, await balanceOf(api, expect, savings.id), 200, 'Savings');
      expect((await api.delete(`/api/import-logs/${log}`)).status).toBe(404);
    }
  ),

  scenario('a shared Google Sheet is read for the mapping step', async (api, expect) => {
    // The Import page's Google Sheets tab sends the link and the tab it last chose.
    const reply = await api.post('/api/import/googlesheet', {
      url: 'https://docs.google.com/spreadsheets/d/contract-sheet/edit#gid=0',
      sheetName: '',
    });
    expectOk(expect, reply, 'POST /api/import/googlesheet');
    expect(reply.body).toMatchObject({
      headers: ['Date', 'Description', 'Amount', 'Category'],
      rows: [
        ['2026-03-01', 'Salary', '2500', 'Salary'],
        ['2026-03-02', 'Groceries', '-45.50', 'Food'],
      ],
      // The tab is the link's gid, or the first: its name is not known, and none is made up.
      sheetNames: [],
      selectedSheet: '',
    });
    expect(SHEETS['contract-sheet']).toContain('Groceries');

    // A tab name sent back is not taken as the tab read: the link says which tab that is.
    const named = await api.post('/api/import/googlesheet', {
      url: 'https://docs.google.com/spreadsheets/d/contract-sheet/edit#gid=0',
      sheetName: 'Sheet1',
    });
    expectOk(expect, named, 'POST /api/import/googlesheet');
    expect(named.body).toMatchObject({ sheetNames: [], selectedSheet: '' });

    // A link that is not a Google Sheet's is refused at the link, in the words the page shows.
    const refused = await api.post('/api/import/googlesheet', {
      url: 'https://example.com/not-a-sheet',
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      error: IMPORT_SOURCE_MESSAGES.url,
      fields: { url: IMPORT_SOURCE_MESSAGES.url },
    });

    // A link from Publish to web names no sheet either runtime can fetch (its id was read as "e"),
    // so it is refused at the link in words that say which link to paste, and nothing is fetched.
    const published = await api.post('/api/import/googlesheet', {
      url: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vContractOnly/pubhtml',
    });
    expect(published.status).toBe(400);
    expect(published.body).toEqual({
      error: IMPORT_SOURCE_MESSAGES.published,
      fields: { url: IMPORT_SOURCE_MESSAGES.published },
    });

    // A sheet shared with no one cannot be read in any way either runtime tries. Both say how to
    // share it, or to upload it instead, in one set of words as `error` and with no field named:
    // the Import page and Add a sheet show that at the link.
    const unread = await api.post('/api/import/googlesheet', {
      url: 'https://docs.google.com/spreadsheets/d/contract-unshared-sheet/edit',
    });
    // DIFFERENCE sheet-unread-status
    expect(unread.status).toBe(api.runtime === 'worker' ? 501 : 422);
    expect(unread.body).toMatchObject({ error: IMPORT_SOURCE_MESSAGES.sheetUnreadable });
    expect(unread.body.fields).toBeUndefined();
  }),

  scenario('a spreadsheet file is uploaded for the mapping step', async (api, expect) => {
    // The Import page's file tab posts the file as a form (handleFileUpload).
    const form = new FormData();
    form.append(
      'file',
      new File(
        ['Date,Description,Amount\n2026-03-01,Salary,2500\n2026-03-02,Groceries,-45.50\n'],
        'statement.csv',
        { type: 'text/csv' }
      )
    );
    const reply = await api.post('/api/import/upload', form);
    expectOk(expect, reply, 'POST /api/import/upload');
    // The header row, the rows under it as lists of cells, and the sheets: what the mapping step
    // reads in both modes (shared/importUpload.ts).
    expect(reply.body).toEqual({
      headers: ['Date', 'Description', 'Amount'],
      rows: [
        ['2026-03-01', 'Salary', '2500'],
        ['2026-03-02', 'Groceries', '-45.50'],
      ],
      selectedSheet: 'CSV',
      sheetNames: ['CSV'],
    });

    // No file is refused at the file, in the same words.
    const empty = await api.post('/api/import/upload', new FormData());
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({
      error: IMPORT_UPLOAD_MESSAGES.file,
      fields: { file: IMPORT_UPLOAD_MESSAGES.file },
    });
  }),

  scenario(
    'bank-import rules round-trip via REST, import dry-run/commit, export, and reset',
    async (api, expect) => {
      const initial = await api.get('/api/import-rules');
      expectOk(expect, initial, 'GET /api/import-rules');
      expect(initial.body).toMatchObject({
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        hasStoredRules: false,
        categoryRules: [],
      });

      const saved = await api.put('/api/import-rules', {
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        categoryRules: [{ category: 'Company', keywords: ['acme saas'] }],
        transferRules: {
          ownAccounts: ['Everyday'],
          keywords: ['top-up'],
          counterparts: { '1111': 'Everyday' },
        },
      });
      expectOk(expect, saved, 'PUT /api/import-rules');
      expect(saved.body).toMatchObject({
        hasStoredRules: true,
        customCategoryRuleCount: 1,
        customKeywordCount: 1,
      });

      const preview = await api.post('/api/import-rules/import', {
        strategy: 'merge',
        dryRun: true,
        csv: 'category,keyword\nCompany,acme cloud\nTax,porez\n',
      });
      expectOk(expect, preview, 'POST /api/import-rules/import (dryRun)');
      expect(preview.body).toMatchObject({
        dryRun: true,
        strategy: 'merge',
        diff: {
          addedCategories: ['Tax'],
          updatedCategories: ['Company'],
          addedKeywords: 2,
        },
      });
      // Dry-run writes nothing.
      const unchanged = await api.get('/api/import-rules');
      expect(unchanged.body.customCategoryRuleCount).toBe(1);

      const committed = await api.post('/api/import-rules/import', {
        strategy: 'merge',
        dryRun: false,
        csv: 'category,keyword\nCompany,acme cloud\nTax,porez\n',
      });
      expectOk(expect, committed, 'POST /api/import-rules/import (commit)');
      expect(committed.body.rules.customCategoryRuleCount).toBe(2);

      const exportedJson = await api.get('/api/import-rules/export');
      expectOk(expect, exportedJson, 'GET /api/import-rules/export');
      expect(exportedJson.body).toMatchObject({
        $schema: BANK_IMPORT_RULES_SCHEMA,
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
      });

      const exportedCsv = await api.get('/api/import-rules/export?format=csv');
      expectOk(expect, exportedCsv, 'GET /api/import-rules/export?format=csv');
      expect(String(exportedCsv.body)).toContain('Company,acme saas');
      expect(String(exportedCsv.body)).toContain('Tax,porez');

      const reset = await api.delete('/api/import-rules');
      expectOk(expect, reset, 'DELETE /api/import-rules');
      expect(reset.body).toMatchObject({
        hasStoredRules: false,
        customCategoryRuleCount: 0,
      });
    }
  ),
];
