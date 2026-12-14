import { autoDetectMapping } from '../../importMapping';
import { processFiles } from '../../bankImport/process';
import { addCategory, balanceOf, expectMoney, listTransactions, rowsOf } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { profileList } from './profiles';

// Three readings the import got wrong (L2b, shared/importPlan.ts): a value the rule set calls
// excluded, an income whose Category and Means of Payment are both accounts, and a row that moves
// money to or from a bank's own sub-account. Every name, amount and date is invented.

/** Date, description, amount, category, means of payment, type, notes. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  notes: 6,
};

async function run(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    defaultCurrency: 'EUR',
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

async function read(api: ContractApi, expect: Expect, path: string): Promise<Json> {
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

/** The profile's rule set, with the parts given: no keyword rules of its own. */
async function rules(api: ContractApi, expect: Expect, parts: Record<string, unknown>) {
  const saved = await api.put('/api/import-rules', {
    version: 1,
    mode: 'extend',
    baseGroup: 'croatian',
    categoryRules: [],
    transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
    ...parts,
  });
  expectOk(expect, saved, 'PUT /api/import-rules');
}

async function categoryNamed(api: ContractApi, expect: Expect, name: string): Promise<Json> {
  const found = (await rowsOf(api, expect, '/api/categories')).find((c) => c.name === name);
  expect(found, `a category named ${name}`).toBeDefined();
  return found!;
}

async function toCheck(api: ContractApi, expect: Expect): Promise<Json> {
  return read(api, expect, '/api/transfer-reviews');
}

const REVOLUT_HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

/**
 * A Revolut statement read the way the Bank Imports tab reads one (processFiles), sent the way the
 * Import page sends it: the rows, their lines, the account and bank each line's statement is of.
 */
async function importRevolut(
  api: ContractApi,
  expect: Expect,
  lines: string[],
  categoryTypes: Record<string, string>
): Promise<Json> {
  const bytes = new TextEncoder().encode([REVOLUT_HEADER, ...lines].join('\n'));
  const read = await processFiles([
    { filename: 'account-statement.csv', bytes, targetAccount: 'Revolut' },
  ]);
  expect(read.perFile[0]?.bankId).toBe('revolut');
  expect(read.statementBanks).toEqual(lines.map(() => 'revolut'));
  const reply = await api.post('/api/import/execute', {
    rows: read.rows,
    mapping: autoDetectMapping(read.headers),
    sourceRows: read.sourceRows,
    occurrences: read.occurrences,
    statementAccounts: read.statementAccounts,
    statementBanks: read.statementBanks,
    categoryTypes,
    defaultCurrency: 'EUR',
    source: { kind: 'csv', ref: 'account-statement.csv', statement: true },
  });
  expectOk(expect, reply, 'POST /api/import/execute (a Revolut statement)');
  return reply.body;
}

export const importReadings = [
  scenario(
    'a name the rule set calls excluded files its rows under a category made out of totals, once',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      await rules(api, expect, { nameRoles: { 'Business costs': 'excluded' } });
      const rows = [
        ['2026-10-14', 'Desk lamp', '-120.00', 'Business costs', 'Checking', 'Expense', ''],
        ['2026-10-15', 'Weekly shop', '-45.50', 'Groceries', 'Checking', 'Expense', ''],
      ];
      // The request types Checking and Groceries and leaves Business costs to the rule set, as
      // the API and the MCP's statement import do.
      const types = { categoryTypes: { Checking: 'account', Groceries: 'expense' } };
      expect(await run(api, expect, rows, types)).toMatchObject({ imported: 2 });

      const business = await categoryNamed(api, expect, 'Business costs');
      expect(business.type).toBe('expense');
      expect(Boolean(business.exclude_from_totals)).toBe(true);
      expect(Boolean((await categoryNamed(api, expect, 'Groceries')).exclude_from_totals)).toBe(
        false
      );
      const lamp = (await listTransactions(api, expect)).find((t) => t.description === 'Desk lamp');
      expect(lamp).toMatchObject({ type: 'expense', category_id: business.id });

      // Totals and charts leave its row out; the balance moves as the bank's did.
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalExpenses: 45.5,
        dataScope: { excludedExpense: 120, excludedCount: 1 },
      });
      const trends = await read(
        api,
        expect,
        '/api/analytics/category-trends?year=2026&type=expense'
      );
      expect(trends.datasets.map((d: Json) => d.category)).toEqual(['Groceries']);
      expectMoney(expect, await balanceOf(api, expect, checking), 834.5, 'Checking');

      // A second import of the same rows adds nothing.
      expect(await run(api, expect, rows, types)).toMatchObject({ imported: 0 });
      expect(await listTransactions(api, expect)).toHaveLength(2);
    }
  ),

  scenario(
    'a category of that name that counts stays as it is, and Turn it on takes it out',
    async (api, expect) => {
      await account(api, expect, 'Checking', 1000);
      const office = await addCategory(api, expect, 'Office');
      await rules(api, expect, { nameRoles: { office: 'excluded' } });
      const rows = [['2026-10-16', 'Printer ink', '-35.00', 'Office', 'Checking', 'Expense', '']];
      const types = { categoryTypes: { Checking: 'account' } };

      const preview = await run(api, expect, rows, { ...types, dry_run: true });
      const action = {
        label: 'Turn it on',
        method: 'PUT',
        path: `/api/categories/${office}`,
        body: { exclude_from_totals: true },
      };
      expect(preview.issues).toEqual([
        {
          kind: 'excluded_counted',
          group: 'notes',
          rows: [0],
          names: ['Office'],
          message:
            '1 row files under Office, which is set to Excluded from totals here, but that category counts in your totals and charts. The import does not change it: turn on Exclude from totals & charts for Office to keep it out.',
          category: { id: office, name: 'Office' },
          action,
        },
      ]);

      const imported = await run(api, expect, rows, types);
      expect(imported).toMatchObject({ imported: 1 });
      expect(imported.issues).toEqual([
        expect.objectContaining({
          kind: 'excluded_counted',
          message:
            '1 row was filed under Office, which was set to Excluded from totals, but that category counts in your totals and charts. The import did not change it: turn on Exclude from totals & charts for Office to keep it out.',
          action,
        }),
      ]);
      // The import changed no category: the row counts.
      expect(
        Boolean((await read(api, expect, `/api/categories/${office}`)).exclude_from_totals)
      ).toBe(false);
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalExpenses: 35,
      });

      // Turn it on, through the route the finding names.
      expectOk(expect, await api.put(action.path, action.body), 'PUT the finding action');
      expect(
        Boolean((await read(api, expect, `/api/categories/${office}`)).exclude_from_totals)
      ).toBe(true);
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalExpenses: 0,
        dataScope: { excludedExpense: 35, excludedCount: 1 },
      });

      // A second import adds nothing, and finds nothing to say.
      const again = await run(api, expect, rows, types);
      expect(again).toMatchObject({ imported: 0 });
      expect(again.issues.map((issue: Json) => issue.kind)).not.toContain('excluded_counted');
    }
  ),

  scenario(
    'an income from one account into another is one transfer with its source; a swapped refund reads as before',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const jar = await account(api, expect, 'Jar', 200);
      const shoes = await addCategory(api, expect, 'Shoes');
      const body = await run(
        api,
        expect,
        [
          ['2026-10-14', 'Back from the jar', '60.00', 'Jar', 'Checking', 'Income', ''],
          ['2026-10-15', 'Shoes returned', '25.00', 'Checking', 'Shoes', 'Income', ''],
        ],
        { categoryTypes: { Checking: 'account', Jar: 'account', Shoes: 'expense' } }
      );
      expect(body).toMatchObject({ imported: 2 });
      expect(body.issues.map((issue: Json) => issue.kind).sort()).toEqual([
        'income_from_account',
        'refund_swapped',
      ]);

      const rows = await listTransactions(api, expect);
      const moved = rows.find((t) => t.description === 'Back from the jar');
      expect(moved).toMatchObject({
        type: 'transfer',
        account_id: jar,
        transfer_account_id: checking,
      });
      expect(moved?.category_id ?? null).toBeNull();
      const refund = rows.find((t) => t.description === 'Shoes returned');
      expect(refund).toMatchObject({ type: 'income', account_id: checking, category_id: shoes });
      expect(refund?.transfer_account_id ?? null).toBeNull();

      expectMoney(expect, await balanceOf(api, expect, checking), 1085, 'Checking');
      expectMoney(expect, await balanceOf(api, expect, jar), 140, 'Jar');
      // Each row keeps its source record: the transfer has its one.
      expect((await api.stored(api.profile))['transaction sources']).toBe(2);
      // The transfer counts in no totals.
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalIncome: 25,
      });
    }
  ),

  scenario(
    'a pocket move on a Revolut statement and the move it pairs with, a day apart, are one transfer',
    async (api, expect) => {
      const revolut = await account(api, expect, 'Revolut', 1000);
      const everyday = await account(api, expect, 'Everyday', 0);
      // The other account's row is in the app already.
      expect(
        await run(
          api,
          expect,
          [['2026-10-15', 'From Revolut Holiday', '150.00', '', 'Everyday', 'Income', '']],
          { categoryTypes: { Everyday: 'account' } }
        )
      ).toMatchObject({ imported: 1 });

      const body = await importRevolut(
        api,
        expect,
        [
          'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,To EUR Holiday,-150.00,0.00,EUR,COMPLETED,850.00',
          'Card Payment,Current,2026-10-14 12:00:00,2026-10-14 12:00:05,Bakery,-4.20,0.00,EUR,COMPLETED,845.80',
        ],
        { Revolut: 'account', Everyday: 'account' }
      );
      expect(body).toMatchObject({ imported: 1, linked: 1, to_check: 0 });

      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(2);
      const move = rows.find((t) => t.type === 'transfer');
      expect(move).toMatchObject({ account_id: revolut, transfer_account_id: everyday });
      expect(rows.filter((t) => t.type === 'income')).toEqual([]);
      expectMoney(expect, await balanceOf(api, expect, revolut), 845.8, 'Revolut');
      expectMoney(expect, await balanceOf(api, expect, everyday), 150, 'Everyday');
      // The transfer keeps both rows' sources; nothing waits.
      expect((await api.stored(api.profile))['transaction sources']).toBe(3);
      expect((await toCheck(api, expect)).counts).toEqual({ pair: 0, card_wallet: 0, waiting: 0 });
      // No category was made for a move.
      expect((await rowsOf(api, expect, '/api/categories')).map((c) => c.name)).not.toContain(
        'Sub-account moves'
      );
    }
  ),

  scenario(
    'a sub-account move with nothing to pair waits out of totals, survives a backup, and links later',
    async (api, expect) => {
      const revolut = await account(api, expect, 'Revolut', 1000);
      const body = await importRevolut(
        api,
        expect,
        [
          'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,From EUR Rainy day,200.00,0.00,EUR,COMPLETED,1200.00',
        ],
        { Revolut: 'account' }
      );
      expect(body).toMatchObject({ imported: 1, linked: 0, to_check: 0 });
      expect(body.issues.map((issue: Json) => issue.kind)).toEqual(['sub_account_held']);

      // Filed under Sub-account moves, kept out of totals: never income.
      const held = await categoryNamed(api, expect, 'Sub-account moves');
      expect(Boolean(held.exclude_from_totals)).toBe(true);
      const [row] = await listTransactions(api, expect);
      expect(row).toMatchObject({ category_id: held.id, account_id: revolut });
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalIncome: 0,
        dataScope: { excludedIncome: 200, excludedCount: 1 },
      });
      expectMoney(expect, await balanceOf(api, expect, revolut), 1200, 'Revolut');

      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
      const [item] = listed.items;
      expect(item).toMatchObject({
        kind: 'waiting',
        reasons: ['sub_account'],
        proposal: { to_account_id: revolut, amount: 200 },
      });
      expect(item.rows).toHaveLength(1);
      expect(item.rows[0]).toMatchObject({
        transaction_id: row.id,
        description: 'From EUR Rainy day',
      });
      expect(item.reason).toContain('sub-account you have no account for');
      // One row: nothing to link it with yet.
      const refused = await api.post(`/api/transfer-reviews/${item.id}/decide`, {
        action: 'link',
        dryRun: false,
      });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toContain('has one row, waiting for the move that funded it');

      // A backup and a restore keep it waiting.
      const file = await api.unscoped.get('/api/export');
      expectOk(expect, file, 'GET /api/export');
      expectOk(expect, await api.unscoped.post('/api/import', file.body), 'POST /api/import');
      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const restored = api.as(me.id as number);
      const kept = await toCheck(restored, expect);
      expect(kept.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });

      // The move that funded it comes in with a later import: one transfer, and nothing waits.
      const accounts = await rowsOf(restored, expect, '/api/accounts');
      const restoredRevolut = accounts.find((a) => a.name === 'Revolut')!.id as number;
      const checking = await account(restored, expect, 'Checking', 1000);
      expect(
        await run(
          restored,
          expect,
          [['2026-10-13', 'Transfer to Revolut', '-200.00', '', 'Checking', 'Expense', '']],
          { categoryTypes: { Checking: 'account', Revolut: 'account' } }
        )
      ).toMatchObject({ imported: 0, linked: 1 });
      const [move] = await listTransactions(restored, expect);
      expect(move).toMatchObject({
        type: 'transfer',
        account_id: checking,
        transfer_account_id: restoredRevolut,
      });
      expect((await toCheck(restored, expect)).counts).toEqual({
        pair: 0,
        card_wallet: 0,
        waiting: 0,
      });
      expectMoney(expect, await balanceOf(restored, expect, checking), 800, 'Checking');
      expectMoney(expect, await balanceOf(restored, expect, restoredRevolut), 1200, 'Revolut');
    }
  ),

  scenario(
    'a rules CSV carries names and their roles in a third column, both ways',
    async (api, expect) => {
      const csv = 'category,keyword,role\nBusiness costs,cowork,excluded\nHoliday,,account\n';
      const preview = await api.post('/api/import-rules/import', {
        strategy: 'merge',
        dryRun: true,
        csv,
      });
      expectOk(expect, preview, 'POST /api/import-rules/import (dryRun)');
      expect(preview.body.diff).toMatchObject({
        addedCategories: ['Business costs'],
        nameRolesChanged: 2,
      });
      expect((await read(api, expect, '/api/import-rules')).nameRoles).toBeUndefined();

      const committed = await api.post('/api/import-rules/import', { strategy: 'merge', csv });
      expectOk(expect, committed, 'POST /api/import-rules/import');
      expect((await read(api, expect, '/api/import-rules')).nameRoles).toEqual({
        'Business costs': 'excluded',
        Holiday: 'account',
      });
      const exported = await api.get('/api/import-rules/export?format=csv');
      expectOk(expect, exported, 'GET /api/import-rules/export?format=csv');
      expect(String(exported.body)).toBe(csv);

      // A file of two columns gives no roles: the stored ones stay.
      expectOk(
        expect,
        await api.post('/api/import-rules/import', {
          strategy: 'merge',
          csv: 'category,keyword\nTax,porez\n',
        }),
        'POST /api/import-rules/import (two columns)'
      );
      expect((await read(api, expect, '/api/import-rules')).nameRoles).toEqual({
        'Business costs': 'excluded',
        Holiday: 'account',
      });
    }
  ),

  scenario(
    'a phrase the rule set adds reads a sheet row as a move, on an account of any bank',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const holiday = await account(api, expect, 'Holiday', 0);
      const rows = [
        ['2026-10-14', 'Move to Holiday', '-80.00', 'Other', 'Checking', 'Expense', ''],
        ['2026-10-15', 'To pocket', '-5.00', 'Other', 'Checking', 'Expense', ''],
      ];
      const types = {
        categoryTypes: { Checking: 'account', Holiday: 'account', Other: 'expense' },
      };
      // Without the phrase, both rows are spending; a bank's own wording is not read on an
      // account of no bank that has it.
      const before = await run(api, expect, rows, { ...types, dry_run: true });
      expect(before.issues.map((issue: Json) => issue.kind)).toEqual([]);

      await rules(api, expect, { subAccountPhrases: ['Move to <name>'] });
      const body = await run(api, expect, rows, types);
      expect(body).toMatchObject({ imported: 2 });
      expect(body.issues.map((issue: Json) => issue.kind)).toEqual(['sub_account_move']);
      const listed = await listTransactions(api, expect);
      expect(listed.find((t) => t.description === 'Move to Holiday')).toMatchObject({
        type: 'transfer',
        account_id: checking,
        transfer_account_id: holiday,
      });
      expect(listed.find((t) => t.description === 'To pocket')).toMatchObject({ type: 'expense' });
      expectMoney(expect, await balanceOf(api, expect, holiday), 80, 'Holiday');
    }
  ),
];
