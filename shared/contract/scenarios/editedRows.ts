/**
 * A row changed in the sheet since an import brought it in (shared/editedRows.ts): the next read
 * of the sheet changes the transaction it became, and no second one comes in. Every name and
 * amount is invented.
 */
import { addCategory, balanceOf, expectMoney, listTransactions } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { accountBody } from './accounts';

/** Date, description, amount, category, means of payment, type. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
};

/** March in a household's sheet, as it stood at the first import. */
const SHEET = [
  ['2026-03-01', 'Rent', '650.00', 'Home', 'Everyday', 'Expense'],
  ['2026-03-03', 'Bakery', '3.40', 'Food', 'Everyday', 'Expense'],
  ['2026-03-05', 'Cinema', '12.00', 'Fun', 'Everyday', 'Expense'],
  ['2026-03-07', 'Market', '21.50', 'Food', 'Cash', 'Expense'],
  ['2026-03-09', 'Parking', '1.60', 'Car', 'Everyday', 'Expense'],
];

/** The sheet with one row changed: `row` its place, from 0, and the cells that are different. */
const changed = (row: number, cells: Record<number, string>, sheet = SHEET): string[][] =>
  sheet.map((line, i) => (i === row ? line.map((cell, at) => cells[at] ?? cell) : line));

async function read(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    categoryTypes: { Everyday: 'account', Cash: 'account' },
    defaultCurrency: 'EUR',
    source: { kind: 'sheet', ref: null },
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

/** Two accounts of 1000, and the sheet's five rows in them. */
async function household(api: ContractApi, expect: Expect) {
  const accountOf = (name: string) =>
    added(api, expect, '/api/accounts', {
      ...accountBody(name, 1000),
      starting_date: '2026-02-28',
    });
  const everyday = await accountOf('Everyday');
  const cash = await accountOf('Cash');
  for (const name of ['Home', 'Food', 'Fun', 'Car']) await addCategory(api, expect, name);
  const first = await read(api, expect, SHEET, { importId: 'edited-first', edits: 'sure' });
  expect(first).toMatchObject({ imported: 5, edited: 0, edits: [] });
  return { everyday, cash };
}

/** What the list says of the rows named so. */
async function said(api: ContractApi, expect: Expect, description: string) {
  const rows = await listTransactions(api, expect);
  return rows
    .filter((row) => row.description === description)
    .map((row) => ({
      date: String(row.date).slice(0, 10),
      amount: Math.abs(Number(row.amount)),
      account_id: row.account_id,
    }));
}

const kinds = (answer: Json): string[] => (answer.issues as Json[]).map((issue) => issue.kind);

export const editedRowsScenarios = [
  scenario(
    'a date put right in the sheet moves the transaction, and no second one comes in',
    async (api, expect) => {
      const { everyday } = await household(api, expect);
      const [cinema] = (await listTransactions(api, expect)).filter(
        (row) => row.description === 'Cinema'
      );
      const sheet = changed(2, { 0: '2026-03-04' });

      // The preview sends the sheet whole, and names the row beside the line it replaced.
      const preview = await read(api, expect, sheet, { dry_run: true, edits: 'sure' });
      expect(preview).toMatchObject({ imported: 0, duplicates: 4, edited: 1, edited_indices: [2] });
      const line = { description: 'Cinema', amount: 12, currency: 'EUR', account: 'Everyday' };
      expect(preview.edits).toEqual([
        {
          row: 2,
          source_id: expect.any(Number),
          transaction_id: cinema!.id,
          changed: 'date',
          was: { date: '2026-03-05', ...line },
          line: { date: '2026-03-04', ...line },
          kept: null,
          applies: true,
        },
      ]);
      expect(preview.issues[0].message).toBe(
        '1 row changed in your sheet since it was imported (Cinema): its transaction takes the change.'
      );
      expect(await said(api, expect, 'Cinema')).toMatchObject([{ date: '2026-03-05' }]);

      // The import names the pair, as only the rows ticked are sent.
      const done = await read(api, expect, sheet, {
        importId: 'edited-date',
        edits: [{ row: 2, source_id: preview.edits[0].source_id }],
      });
      expect(done).toMatchObject({ imported: 0, duplicates: 4, edited: 1 });
      expect(kinds(done)).toEqual(['row_edited']);
      const rows = await listTransactions(api, expect);
      expect(rows).toHaveLength(5);
      expect(rows.find((row) => row.id === cinema!.id)).toMatchObject({
        date: '2026-03-04',
        category_id: cinema!.category_id,
      });
      expectMoney(expect, await balanceOf(api, expect, everyday), 333, 'Everyday');

      // Read again, the line is known: nothing to change, nothing to say.
      const again = await read(api, expect, sheet, { importId: 'edited-again', edits: 'sure' });
      expect(again).toMatchObject({ imported: 0, duplicates: 5, edited: 0, edits: [] });
      expect(again.issues).toEqual([]);
    }
  ),

  scenario(
    'an amount, the words or the account put right change just that, and the balances with it',
    async (api, expect) => {
      const { everyday, cash } = await household(api, expect);
      const before = await listTransactions(api, expect);
      const idOf = (description: string) =>
        before.find((row) => row.description === description)!.id;

      const amount = changed(1, { 2: '4.30' });
      expect(
        await read(api, expect, amount, { importId: 'edited-amount', edits: 'sure' })
      ).toMatchObject({ imported: 0, edited: 1, edits: [{ changed: 'amount', applies: true }] });
      expect(await said(api, expect, 'Bakery')).toEqual([
        { date: '2026-03-03', amount: 4.3, account_id: everyday },
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 332.1, 'Everyday, 0.90 less');

      const words = changed(4, { 1: 'Garage Example' }, amount);
      expect(
        await read(api, expect, words, { importId: 'edited-words', edits: 'sure' })
      ).toMatchObject({ imported: 0, edited: 1, edits: [{ changed: 'description' }] });
      expect(await said(api, expect, 'Parking')).toEqual([]);
      expect(await said(api, expect, 'Garage Example')).toEqual([
        { date: '2026-03-09', amount: 1.6, account_id: everyday },
      ]);

      const paid = changed(2, { 4: 'Cash' }, words);
      expect(
        await read(api, expect, paid, { importId: 'edited-account', edits: 'sure' })
      ).toMatchObject({ imported: 0, edited: 1, edits: [{ changed: 'account' }] });
      expect(await said(api, expect, 'Cinema')).toEqual([
        { date: '2026-03-05', amount: 12, account_id: cash },
      ]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 344.1, 'Everyday, 12 back');
      expectMoney(expect, await balanceOf(api, expect, cash), 966.5, 'Cash, 12 less');

      const after = await listTransactions(api, expect);
      expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());
      expect(after.find((row) => row.description === 'Garage Example')!.id).toBe(idOf('Parking'));
      expect(
        await read(api, expect, paid, { importId: 'edited-all', edits: 'sure' })
      ).toMatchObject({ imported: 0, duplicates: 5, edited: 0 });
    }
  ),

  scenario(
    'one cent put right is a change too, and a row takes the line with its own amount',
    async (api, expect) => {
      const { everyday } = await household(api, expect);
      const sheet = changed(1, { 2: '3.41' });
      const preview = await read(api, expect, sheet, { dry_run: true, edits: 'sure' });
      expect(preview).toMatchObject({ imported: 0, duplicates: 4, edited: 1 });
      const done = await read(api, expect, sheet, {
        importId: 'edited-cent',
        edits: [{ row: 1, source_id: preview.edits[0].source_id }],
      });
      expect(done).toMatchObject({ imported: 0, duplicates: 4, edited_indices: [1] });
      expect(await said(api, expect, 'Bakery')).toMatchObject([{ amount: 3.41 }]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 332.99, 'Everyday, a cent less');

      // Two of a day, a cent apart, in either order: each is its own.
      const both = [...sheet, ['2026-03-03', 'Bakery', '3.42', 'Food', 'Everyday', 'Expense']];
      expect(
        await read(api, expect, both, { importId: 'edited-two', edits: 'sure' })
      ).toMatchObject({ imported: 1, edited: 0 });
      const turned = [both[0]!, both[5]!, ...both.slice(2, 5), both[1]!];
      expect(
        await read(api, expect, turned, { importId: 'edited-turned', edits: 'sure' })
      ).toMatchObject({ imported: 0, duplicates: 6, edited: 0, edits: [] });
    }
  ),

  scenario(
    'a caller that says nothing about edits gets the row as a new one, as before',
    async (api, expect) => {
      await household(api, expect);
      const done = await read(api, expect, changed(2, { 0: '2026-03-04' }), {
        importId: 'edited-unasked',
      });
      expect(done).toMatchObject({ imported: 1, edited: 0, edits: [] });
      expect(await said(api, expect, 'Cinema')).toHaveLength(2);
    }
  ),

  scenario(
    'a payment added beside the same one is a new one, and so is a row with two things changed',
    async (api, expect) => {
      await household(api, expect);
      // A second cinema two days later: the first is still in the sheet.
      const second = [...SHEET, ['2026-03-07', 'Cinema', '12.00', 'Fun', 'Everyday', 'Expense']];
      expect(
        await read(api, expect, second, { importId: 'edited-second', edits: 'sure' })
      ).toMatchObject({ imported: 1, edited: 0 });
      expect(await said(api, expect, 'Cinema')).toHaveLength(2);

      const twice = changed(1, { 0: '2026-03-04', 2: '4.30' }, second);
      expect(
        await read(api, expect, twice, { importId: 'edited-twice', edits: 'sure' })
      ).toMatchObject({ imported: 1, edited: 0 });
      expect(await said(api, expect, 'Bakery')).toHaveLength(2);
    }
  ),

  scenario(
    'what the person changed in the app stays, and the sheet asks once',
    async (api, expect) => {
      const { everyday } = await household(api, expect);
      const [bakery] = (await listTransactions(api, expect)).filter(
        (row) => row.description === 'Bakery'
      );
      const theirs = await api.put(`/api/transactions/${bakery!.id}`, {
        description: 'Bakery',
        amount: 3.4,
        date: '2026-03-02',
        type: 'expense',
        account_id: everyday,
        category_id: bakery!.category_id,
      });
      expectOk(expect, theirs, 'PUT /api/transactions/:id');

      const sheet = changed(1, { 0: '2026-03-04' });
      const done = await read(api, expect, sheet, { importId: 'edited-theirs', edits: 'sure' });
      expect(done).toMatchObject({
        imported: 0,
        duplicates: 5,
        edited: 0,
        edits: [{ row: 1, changed: 'date', kept: 'here', applies: false }],
      });
      expect(done.issues[0]).toMatchObject({
        kind: 'edit_kept',
        message:
          '1 row changed in your sheet (Bakery), and its transaction here changed too: it stays as it is.',
      });
      expect(await said(api, expect, 'Bakery')).toMatchObject([{ date: '2026-03-02' }]);

      const again = await read(api, expect, sheet, { importId: 'edited-theirs-2', edits: 'sure' });
      expect(again).toMatchObject({ imported: 0, duplicates: 5, edits: [] });
      expect(again.issues).toEqual([]);
    }
  ),

  scenario(
    'a change inside a checked period moves the row there, and never the check',
    async (api, expect) => {
      const { everyday } = await household(api, expect);
      // 1000 less the four rows of Everyday: the check agrees with them.
      for (const [day, balance] of [
        ['2026-03-04', 346.6],
        ['2026-03-20', 333],
      ] as const) {
        const saved = await api.post(`/api/accounts/${everyday}/anchors`, {
          as_of_date: day,
          balance,
        });
        expectOk(expect, saved, 'POST /api/accounts/:id/anchors');
      }

      // From the 9th to the 11th, between the two checks: neither moves.
      const moved = changed(4, { 0: '2026-03-11' });
      expect(
        await read(api, expect, moved, { importId: 'edited-inside', edits: 'sure' })
      ).toMatchObject({ imported: 0, edited: 1, edits: [{ kept: null, applies: true }] });
      expect(await said(api, expect, 'Parking')).toMatchObject([{ date: '2026-03-11' }]);

      // From the 5th to the 3rd, across the first check: the transaction stays.
      const across = changed(2, { 0: '2026-03-03' }, moved);
      const kept = await read(api, expect, across, { importId: 'edited-across', edits: 'sure' });
      expect(kept).toMatchObject({
        imported: 0,
        edited: 0,
        waiting_at_checks: { total: 0 },
        edits: [{ changed: 'date', kept: 'check', applies: false }],
      });
      expect(kept.issues[0].message).toBe(
        '1 row changed in your sheet (Cinema) on days a balance check covers, so its transaction stays as it is. To change it, edit it in Transactions.'
      );
      expect(await said(api, expect, 'Cinema')).toMatchObject([{ date: '2026-03-05' }]);

      const checks = await api.get(`/api/accounts/${everyday}/anchors`);
      expectOk(expect, checks, 'GET /api/accounts/:id/anchors');
      const drifts = (checks.body.anchors as Json[])
        .filter((check) => ['2026-03-04', '2026-03-20'].includes(check.as_of_date))
        .map((check) => check.drift);
      expect(drifts).toEqual([0, 0]);
      expectMoney(expect, await balanceOf(api, expect, everyday), 333, 'Everyday');
    }
  ),

  scenario(
    'a row the person deleted here took the place already, so the next one like it comes in',
    async (api, expect) => {
      await household(api, expect);
      // Without edits, as 6.0 read it: the moved row came in beside the first, and they deleted it.
      const moved = changed(2, { 0: '2026-03-04' });
      const twice = await read(api, expect, moved, { importId: 'edited-double' });
      expect(twice).toMatchObject({ imported: 1 });
      const double = (await listTransactions(api, expect)).find(
        (row) => row.description === 'Cinema' && String(row.date).startsWith('2026-03-04')
      );
      const gone = await api.delete(`/api/transactions/${double!.id}`);
      expectOk(expect, gone, 'DELETE /api/transactions/:id');

      const again = [...moved, ['2026-03-06', 'Cinema', '12.00', 'Fun', 'Everyday', 'Expense']];
      const done = await read(api, expect, again, { importId: 'edited-next', edits: 'sure' });
      expect(done).toMatchObject({ imported: 1, edited: 0, edits: [] });
      const days = (await said(api, expect, 'Cinema')).map((row) => row.date).sort();
      expect(days).toEqual(['2026-03-05', '2026-03-06']);
    }
  ),

  scenario(
    'one side of a transfer made from two rows stays as it is, and says so once',
    async (api, expect) => {
      await household(api, expect);
      const both = [
        ...SHEET,
        ['2026-03-10', 'To savings', '100.00', 'Cash', 'Everyday', 'Expense'],
        ['2026-03-10', 'From checking', '100.00', 'Everyday', 'Cash', 'Income'],
      ];
      const first = await read(api, expect, both, {
        importId: 'edited-move',
        edits: 'sure',
        handling: { mirroredMoves: 'link' },
      });
      expect(first.edited).toBe(0);
      const moves = (await listTransactions(api, expect)).filter((row) => row.type === 'transfer');
      expect(moves).toHaveLength(1);

      const sheet = changed(5, { 0: '2026-03-11' }, both);
      const done = await read(api, expect, sheet, { importId: 'edited-side', edits: 'sure' });
      expect(done).toMatchObject({
        imported: 0,
        edited: 0,
        edits: [{ row: 5, changed: 'date', kept: 'transfer', applies: false }],
      });
      expect(done.issues[0].message).toBe(
        '1 row changed in your sheet (To savings), and is one side of a transfer, which stays as it is. To change it, edit it in Transactions.'
      );
      const again = await read(api, expect, sheet, { importId: 'edited-side-2', edits: 'sure' });
      expect(again).toMatchObject({ imported: 0, edits: [] });
      expect(again.issues).toEqual([]);
    }
  ),

  scenario(
    'an amount changed in the sheet keeps the rate the person gave the payment here',
    async (api, expect) => {
      const { everyday } = await household(api, expect);
      const abroad = [...SHEET, ['2026-03-11', 'Museum', '10.00', 'Fun', 'Everyday', 'Expense']];
      await read(api, expect, abroad, { importId: 'edited-abroad', edits: 'sure' });
      const museum = (await listTransactions(api, expect)).find(
        (row) => row.description === 'Museum'
      );
      const rated = await api.put(`/api/transactions/${museum!.id}`, {
        description: 'Museum',
        amount: 10,
        amount_local: 9.2,
        exchange_rate: 0.92,
        date: '2026-03-11',
        type: 'expense',
        account_id: everyday,
        category_id: museum!.category_id,
      });
      expectOk(expect, rated, 'PUT /api/transactions/:id');

      const sheet = changed(5, { 2: '20.00' }, abroad);
      expect(
        await read(api, expect, sheet, { importId: 'edited-rate', edits: 'sure' })
      ).toMatchObject({ edited: 1, edits: [{ changed: 'amount', applies: true }] });
      const after = (await listTransactions(api, expect)).find((row) => row.id === museum!.id);
      expect(after).toMatchObject({ amount_local: 18.4, exchange_rate: 0.92 });
      expect(Math.abs(Number(after!.amount))).toBe(20);
    }
  ),

  scenario(
    'a pair that no longer holds is a new row, and a file never changes a transaction',
    async (api, expect) => {
      await household(api, expect);
      const sheet = changed(2, { 0: '2026-03-04' });
      const wrong = await read(api, expect, sheet, {
        dry_run: true,
        edits: [
          { row: 2, source_id: 999999 },
          { row: 0, source_id: 1 },
        ],
      });
      expect(wrong).toMatchObject({ imported: 1, edited: 0, edits: [] });

      const file = await read(api, expect, sheet, {
        dry_run: true,
        source: { kind: 'csv', ref: 'march.csv' },
        edits: 'sure',
      });
      expect(file).toMatchObject({ imported: 1, edited: 0, edits: [] });
    }
  ),
];
