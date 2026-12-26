import { autoDetectMapping } from '../../importMapping';
import { processFiles } from '../../bankImport/process';
import { addCategory, balanceOf, expectMoney, listTransactions, rowsOf } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account, accountBody } from './accounts';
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
 * A Revolut statement read the way the Bank imports tab reads one (processFiles), sent the way the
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

/** A transfer-to-check item without its own id and time: what it says. */
function said(item: Json): Json {
  const { id: _id, created_at: _created, ...rest } = item;
  return rest;
}

/** Undo an import by its id, as Recent imports does. */
async function undoImport(api: ContractApi, expect: Expect, importId: string): Promise<void> {
  const logged = await api.post('/api/import-logs', {
    import_id: importId,
    source: `${importId}.csv`,
    imported: 1,
    duplicates_skipped: 0,
    accounts_created: 0,
    categories_created: 0,
  });
  expectOk(expect, logged, 'POST /api/import-logs');
  expectOk(
    expect,
    await api.delete(`/api/import-logs/${logged.body.id}`),
    'DELETE /api/import-logs/:id'
  );
}

/**
 * A pocket move on a Revolut statement that nothing pairs with: held under Sub-account moves,
 * waiting. Then a Checking row of a later import links into it. Returns the ids and the waiting
 * item as the import left it.
 */
async function heldThenLinked(api: ContractApi, expect: Expect) {
  const revolut = await account(api, expect, 'Revolut', 1000);
  const checking = await account(api, expect, 'Checking', 1000);
  await importRevolut(
    api,
    expect,
    [
      'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,From EUR Rainy day,200.00,0.00,EUR,COMPLETED,1200.00',
    ],
    { Revolut: 'account' }
  );
  const [waiting] = (await toCheck(api, expect)).items;
  expect(waiting).toMatchObject({ kind: 'waiting' });
  const held = await categoryNamed(api, expect, 'Sub-account moves');
  expect(
    await run(
      api,
      expect,
      [['2026-10-13', 'Transfer to Revolut', '-200.00', '', 'Checking', 'Expense', '']],
      { categoryTypes: { Checking: 'account', Revolut: 'account' }, importId: 'l2b1-checking' }
    )
  ).toMatchObject({ imported: 0, linked: 1 });
  const [move] = await listTransactions(api, expect);
  expect(move).toMatchObject({
    type: 'transfer',
    account_id: checking,
    transfer_account_id: revolut,
  });
  expect((await toCheck(api, expect)).counts).toEqual({ pair: 0, card_wallet: 0, waiting: 0 });
  return { revolut, checking, held, waiting, move };
}

/**
 * The other account's row first, then a pocket move on a Revolut statement that links into it:
 * one transfer, and no Sub-account moves category, since no row was left held.
 */
async function linkedIntoOtherRow(api: ContractApi, expect: Expect) {
  const revolut = await account(api, expect, 'Revolut', 1000);
  const everyday = await account(api, expect, 'Everyday', 0);
  await run(
    api,
    expect,
    [['2026-10-15', 'From Revolut Holiday', '150.00', '', 'Everyday', 'Income', '']],
    { categoryTypes: { Everyday: 'account' }, importId: 'l2b1-everyday' }
  );
  expect(
    await importRevolut(
      api,
      expect,
      [
        'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,To EUR Holiday,-150.00,0.00,EUR,COMPLETED,850.00',
      ],
      { Revolut: 'account', Everyday: 'account' }
    )
  ).toMatchObject({ imported: 0, linked: 1 });
  const [move] = await listTransactions(api, expect);
  expect(move).toMatchObject({
    type: 'transfer',
    account_id: revolut,
    transfer_account_id: everyday,
  });
  const names = (await rowsOf(api, expect, '/api/categories')).map((c) => c.name);
  expect(names).not.toContain('Sub-account moves');
  return { revolut, everyday, move };
}

/** The pocket row read again into Sub-account moves, made out of totals, waiting on its own. */
async function expectPocketRowWaits(
  api: ContractApi,
  expect: Expect,
  revolut: number,
  transactionId: number
) {
  const held = await categoryNamed(api, expect, 'Sub-account moves');
  expect(held).toMatchObject({ type: 'expense' });
  expect(Boolean(held.exclude_from_totals)).toBe(true);
  const pocket = (await listTransactions(api, expect)).find((t) => t.id === transactionId);
  expect(pocket).toMatchObject({
    type: 'expense',
    account_id: revolut,
    category_id: held.id,
    description: 'To EUR Holiday',
  });
  const listed = await toCheck(api, expect);
  expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
  const [item] = listed.items;
  expect(item).toMatchObject({
    kind: 'waiting',
    reasons: ['sub_account'],
    proposal: {
      from_account_id: revolut,
      to_account_id: null,
      amount: 150,
      currency: 'EUR',
      date: '2026-10-14',
      transfer_date: null,
      description: 'To EUR Holiday',
    },
  });
  expect(item.rows).toHaveLength(1);
  expect(item.rows[0]).toMatchObject({ transaction_id: transactionId });
  expect(item.reason).toContain('sub-account you have no account for');
}

/**
 * A pocket move on the Spending account that links into the Everyday account's row, a day later,
 * then unlinked: the pocket row is read again on its own, with the rule set and the account's bank.
 * Returns the ids and the row read again.
 */
async function unlinkedPocketRow(
  api: ContractApi,
  expect: Expect,
  spending: number,
  description: string
): Promise<number> {
  const everyday = await account(api, expect, 'Everyday', 0);
  await run(
    api,
    expect,
    [['2026-10-16', 'Top-up from Spending', '60.00', '', 'Everyday', 'Income', '']],
    {
      categoryTypes: { Everyday: 'account' },
    }
  );
  expect(
    await run(api, expect, [['2026-10-15', description, '-60.00', '', 'Spending', 'Expense', '']], {
      categoryTypes: { Spending: 'account', Everyday: 'account' },
    })
  ).toMatchObject({ imported: 0, linked: 1 });
  const [move] = await listTransactions(api, expect);
  expect(move).toMatchObject({
    type: 'transfer',
    account_id: spending,
    transfer_account_id: everyday,
  });
  const split = await api.post(`/api/transactions/${move.id}/unlink`, {});
  expectOk(expect, split, 'POST /api/transactions/:id/unlink');
  const held = await categoryNamed(api, expect, 'Sub-account moves');
  const pocket = (await listTransactions(api, expect)).find(
    (t) => t.id === split.body.rebuilt_transaction_id
  );
  expect(pocket).toMatchObject({ type: 'expense', account_id: spending, category_id: held.id });
  const listed = await toCheck(api, expect);
  expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
  expect(listed.items[0].rows[0]).toMatchObject({ transaction_id: pocket!.id, description });
  return pocket!.id as number;
}

/**
 * Two moves on Spending the rule set reads as held sub-account rows, each with a Checking row four
 * days away: too far apart to link, so each waits as a pair to check and neither waits alone.
 */
async function heldInPairs(api: ContractApi, expect: Expect) {
  await rules(api, expect, { subAccountPhrases: ['Move to <name>'] });
  const spending = await account(api, expect, 'Spending', 500);
  await account(api, expect, 'Checking', 1000);
  const body = await run(
    api,
    expect,
    [
      ['2026-10-14', 'Move to Rainy day', '-80.00', '', 'Spending', 'Expense', ''],
      ['2026-10-18', 'From spending', '80.00', '', 'Checking', 'Income', ''],
      ['2026-10-20', 'Move to Holiday', '-45.50', '', 'Spending', 'Expense', ''],
      ['2026-10-24', 'Spending top-up', '45.50', '', 'Checking', 'Income', ''],
    ],
    { categoryTypes: { Checking: 'account', Spending: 'account' }, importId: 'l4a-pairs' }
  );
  expect(body).toMatchObject({ imported: 4, linked: 0, to_check: 2 });
  const listed = await toCheck(api, expect);
  expect(listed.counts).toEqual({ pair: 2, card_wallet: 0, waiting: 0 });
  const pairOf = (description: string): Json => {
    const found = listed.items.find((item: Json) =>
      item.rows.some((row: Json) => row.description === description)
    );
    expect(found, `the pair with ${description}`).toBeDefined();
    return found;
  };
  return { spending, rainy: pairOf('Move to Rainy day'), holiday: pairOf('Move to Holiday') };
}

async function decideItem(
  api: ContractApi,
  expect: Expect,
  id: number,
  action: string
): Promise<Json> {
  const reply = await api.post(`/api/transfer-reviews/${id}/decide`, { action });
  expectOk(expect, reply, 'POST /api/transfer-reviews/:id/decide');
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
  scenario(
    'unlinking a transfer made into a held row puts it back under Sub-account moves, waiting',
    async (api, expect) => {
      const { revolut, checking, held, waiting, move } = await heldThenLinked(api, expect);

      const split = await api.post(`/api/transactions/${move.id}/unlink`, {});
      expectOk(expect, split, 'POST /api/transactions/:id/unlink');

      // The held row is as the first import left it, and waits again, with the same item.
      const rows = await listTransactions(api, expect);
      expect(rows.find((t) => t.id === move.id)).toMatchObject({
        type: 'income',
        account_id: revolut,
        category_id: held.id,
        description: 'From EUR Rainy day',
      });
      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
      expect(said(listed.items[0])).toEqual(said(waiting));
      // The Checking row is its own expense again; the held row still counts in no total.
      expect(rows.find((t) => t.id === split.body.rebuilt_transaction_id)).toMatchObject({
        type: 'expense',
        account_id: checking,
        category_id: null,
      });
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalIncome: 0,
        totalExpenses: 200,
        dataScope: { excludedIncome: 200, excludedCount: 1 },
      });
      expectMoney(expect, await balanceOf(api, expect, revolut), 1200, 'Revolut');
      expectMoney(expect, await balanceOf(api, expect, checking), 800, 'Checking');
    }
  ),

  scenario(
    'undoing the import that linked into a held row puts it back to waiting',
    async (api, expect) => {
      const { revolut, checking, held, waiting, move } = await heldThenLinked(api, expect);

      await undoImport(api, expect, 'l2b1-checking');

      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: move.id,
        type: 'income',
        account_id: revolut,
        category_id: held.id,
      });
      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
      expect(said(listed.items[0])).toEqual(said(waiting));
      expectMoney(expect, await balanceOf(api, expect, revolut), 1200, 'Revolut');
      expectMoney(expect, await balanceOf(api, expect, checking), 1000, 'Checking');
    }
  ),

  scenario(
    "unlinking a pocket move linked into the other account's row reads it back into Sub-account moves, waiting",
    async (api, expect) => {
      const { revolut, everyday, move } = await linkedIntoOtherRow(api, expect);

      const split = await api.post(`/api/transactions/${move.id}/unlink`, {});
      expectOk(expect, split, 'POST /api/transactions/:id/unlink');

      // The other account's row is its income again; the pocket row waits, out of totals.
      expect((await listTransactions(api, expect)).find((t) => t.id === move.id)).toMatchObject({
        type: 'income',
        account_id: everyday,
        category_id: null,
      });
      await expectPocketRowWaits(api, expect, revolut, split.body.rebuilt_transaction_id);
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalIncome: 150,
        totalExpenses: 0,
        dataScope: { excludedExpense: 150, excludedCount: 1 },
      });
      expectMoney(expect, await balanceOf(api, expect, revolut), 850, 'Revolut');
      expectMoney(expect, await balanceOf(api, expect, everyday), 150, 'Everyday');
    }
  ),

  scenario(
    "undoing the other account's import reads a pocket move linked into it back into Sub-account moves, waiting",
    async (api, expect) => {
      const { revolut, everyday } = await linkedIntoOtherRow(api, expect);

      await undoImport(api, expect, 'l2b1-everyday');

      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(1);
      await expectPocketRowWaits(api, expect, revolut, rows[0].id as number);
      expectMoney(expect, await balanceOf(api, expect, revolut), 850, 'Revolut');
      expectMoney(expect, await balanceOf(api, expect, everyday), 0, 'Everyday');
    }
  ),
  scenario(
    "an unlinked pocket row is read again with the rule set's own phrases",
    async (api, expect) => {
      await rules(api, expect, { subAccountPhrases: ['Move to <name>'] });
      const spending = await account(api, expect, 'Spending', 500);
      await unlinkedPocketRow(api, expect, spending, 'Move to Rainy day');
    }
  ),

  scenario("an unlinked pocket row is read again with its account's bank", async (api, expect) => {
    const spending = await added(api, expect, '/api/accounts', {
      ...accountBody('Spending', 500),
      bank_name: 'Revolut',
    });
    await unlinkedPocketRow(api, expect, spending, 'To EUR Holiday');
  }),
  scenario(
    'keeping apart or dismissing a pair gives its held sub-account row its waiting item back',
    async (api, expect) => {
      const { spending, rainy, holiday } = await heldInPairs(api, expect);
      const heldRow = (pair: Json, description: string) =>
        pair.rows.find((row: Json) => row.description === description);
      const rainyRow = heldRow(rainy, 'Move to Rainy day');
      const holidayRow = heldRow(holiday, 'Move to Holiday');

      expect(await decideItem(api, expect, rainy.id, 'keep_apart')).toMatchObject({
        kept_apart: [rainy.id],
      });
      expect(await decideItem(api, expect, holiday.id, 'dismiss')).toMatchObject({
        dismissed: [holiday.id],
      });

      // Each held row waits again for the move that funded it, as the import would have left it
      // had nothing paired with it.
      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 2 });
      const waitingFor = (transactionId: number): Json =>
        listed.items.find((item: Json) => item.rows[0].transaction_id === transactionId);
      expect(waitingFor(rainyRow.transaction_id)).toMatchObject({
        kind: 'waiting',
        reasons: ['sub_account'],
        proposal: {
          from_account_id: spending,
          to_account_id: null,
          amount: 80,
          currency: 'EUR',
          date: '2026-10-14',
          description: 'Move to Rainy day',
        },
      });
      expect(waitingFor(holidayRow.transaction_id)).toMatchObject({
        kind: 'waiting',
        proposal: { from_account_id: spending, amount: 45.5, date: '2026-10-20' },
      });
      expect(waitingFor(rainyRow.transaction_id).reason).toContain(
        'sub-account you have no account for'
      );
      // The rows are as they were: two held rows out of totals, two incomes.
      expect(await read(api, expect, '/api/dashboard?month=10&year=2026')).toMatchObject({
        totalIncome: 125.5,
        totalExpenses: 0,
      });
    }
  ),

  scenario(
    'keeping apart a pair whose held row already waits leaves that one waiting item as it was',
    async (api, expect) => {
      await account(api, expect, 'Revolut', 1000);
      await account(api, expect, 'Checking', 1000);
      await importRevolut(
        api,
        expect,
        [
          'Transfer,Current,2026-10-14 09:12:00,2026-10-14 09:12:01,From EUR Rainy day,200.00,0.00,EUR,COMPLETED,1200.00',
        ],
        { Revolut: 'account' }
      );
      const [waiting] = (await toCheck(api, expect)).items;
      expect(waiting).toMatchObject({ kind: 'waiting' });
      // A Checking row four days earlier pairs with the held row, too far apart to link.
      await run(
        api,
        expect,
        [['2026-10-10', 'Transfer to Revolut', '-200.00', '', 'Checking', 'Expense', '']],
        { categoryTypes: { Checking: 'account', Revolut: 'account' }, importId: 'l4a-checking' }
      );
      const before = await toCheck(api, expect);
      expect(before.counts).toEqual({ pair: 1, card_wallet: 0, waiting: 1 });
      const pair = before.items.find((item: Json) => item.kind === 'pair');

      await decideItem(api, expect, pair.id, 'keep_apart');

      const listed = await toCheck(api, expect);
      expect(listed.counts).toEqual({ pair: 0, card_wallet: 0, waiting: 1 });
      expect(said(listed.items[0])).toEqual(said(waiting));
    }
  ),
];
