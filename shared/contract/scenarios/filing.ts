import { addCategory, listTransactions, rowsOf, transactionForm } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account, accountBody } from './accounts';
import { mark, named, saveWords } from './filedBy';

// The category of an imported row that came without one of its own (shared/filing): filed where
// the person's earlier rows or a proven keyword are sure, else left open with offers. The preview
// is the import's dry run, so both answer alike. Every name, amount and date is invented.

/** Date, description, amount, category, means of payment, type, beneficiary. */
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  beneficiary: 6,
};
const SHEET = { kind: 'google_sheet', ref: 'ledger' };
const STATEMENT = { kind: 'csv', ref: 'statement.csv', statement: true };

type Fields = Record<string, unknown>;

/** Rows as a sheet's sync sends them. */
async function run(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  fields: Fields = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    defaultCurrency: 'EUR',
    source: SHEET,
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

/** The fields a statement's rows add: what the keyword rules made of each. */
const statement = (guesses: (string | null)[], fields: Fields = {}): Fields => ({
  source: STATEMENT,
  statementAccounts: guesses.map(() => 'Everyday'),
  categoryGuesses: guesses,
  ...fields,
});

const spent = (day: number, description: string, amount: string, category = '', payee = '') => [
  `2026-11-${String(day).padStart(2, '0')}`,
  description,
  `-${amount}`,
  category,
  'Everyday',
  'Expense',
  payee,
];

const categoryNames = async (api: ContractApi, expect: Expect): Promise<string[]> =>
  (await rowsOf(api, expect, '/api/categories')).map((c) => c.name as string);

/** The category's name of the one row named `description`, null for none. */
async function categoryOf(api: ContractApi, expect: Expect, description: string) {
  const row = await named(api, expect, description);
  const all = await rowsOf(api, expect, '/api/categories');
  return all.find((c) => c.id === row.category_id)?.name ?? null;
}

export const filing = [
  scenario(
    'a blank sheet cell is filed by the person’s earlier rows, and a payee they never named is left open',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      await run(api, expect, [
        spent(2, 'KONOBA ZORBLATT ZAGREB', '18.40', 'Eating out'),
        spent(3, 'QUIMBY REPAIRS', '40.00', 'Upkeep'),
      ]);
      const rows = [
        spent(9, 'KONOBA ZORBLATT 0042 SPLIT HR', '22.10'),
        spent(10, 'FIRST TIME PLUMBUS', '7.00'),
      ];
      const preview = await run(api, expect, rows, { dry_run: true });
      expect(preview.filing.learnedFrom).toBe(2);
      expect(preview.filing.rows).toEqual([
        {
          index: 0,
          type: 'expense',
          date: '2026-11-09',
          description: 'KONOBA ZORBLATT 0042 SPLIT HR',
          amount: 22.1,
          currency: 'EUR',
          account: 'Everyday',
          payeeKey: 'expense|konoba zorblatt',
          payee: 'Konoba Zorblatt',
          given: null,
          filed: {
            category: { id: eating, name: 'Eating out' },
            reason: { by: 'history', level: 'both', agreeing: 1, of: 1, rows: 1, words: null },
          },
          offers: [
            {
              category: { id: eating, name: 'Eating out' },
              reason: { by: 'history', level: 'both', agreeing: 1, of: 1, rows: 1, words: null },
            },
          ],
          ready: expect.any(Boolean),
        },
        {
          index: 1,
          type: 'expense',
          date: '2026-11-10',
          description: 'FIRST TIME PLUMBUS',
          amount: 7,
          currency: 'EUR',
          account: 'Everyday',
          payeeKey: 'expense|first time plumbus',
          payee: 'First Time Plumbus',
          given: null,
          filed: null,
          offers: [],
          ready: false,
        },
      ]);
      expect(preview.without_category).toBe(1);

      const ran = await run(api, expect, rows);
      expect(ran).toMatchObject({ imported: 2, without_category: 1 });
      expect(ran.filing).toBeUndefined();
      expect(mark(await named(api, expect, rows[0]![1]!))).toEqual({
        by: 'history',
        category: eating,
        current: eating,
      });
      expect(await categoryOf(api, expect, 'FIRST TIME PLUMBUS')).toBeNull();
    }
  ),

  scenario(
    'a row the app filed teaches nothing until the person confirms it',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await saveWords(api, expect, {
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        categoryRules: [{ category: 'Eating out', keywords: ['zorblatt'] }],
        transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
      });
      await run(
        api,
        expect,
        [spent(2, 'ZORBLATT PLUMBUS', '5.00', 'Eating out')],
        statement(['Eating out'])
      );
      const first = await named(api, expect, 'ZORBLATT PLUMBUS');
      expect(mark(first)).toMatchObject({ by: 'word' });
      // Without the word, the row it filed says nothing.
      await saveWords(api, expect, {
        version: 1,
        mode: 'extend',
        baseGroup: 'croatian',
        categoryRules: [],
        transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
      });
      const next = [spent(4, 'ZORBLATT PLUMBUS', '6.00')];
      const before = await run(api, expect, next, { dry_run: true });
      expect(before.filing).toMatchObject({ learnedFrom: 0, rows: [{ filed: null, offers: [] }] });
      expectOk(
        expect,
        await api.put(`/api/transactions/${first.id}`, { category_id: first.category_id }),
        'PUT /api/transactions/:id'
      );
      const after = await run(api, expect, next, { dry_run: true });
      expect(after.filing).toMatchObject({
        learnedFrom: 1,
        rows: [{ filed: { category: { id: first.category_id } } }],
      });
    }
  ),

  scenario(
    'a built-in keyword is offered, and files once three of the person’s rows bear it out',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const food = await addCategory(api, expect, 'Groceries');
      const rows = [spent(12, 'KONZUM PLUMBUS 0000', '12.00', 'Groceries')];
      const first = await run(api, expect, rows, statement(['Groceries'], { dry_run: true }));
      expect(first.filing.rows[0]).toMatchObject({
        filed: null,
        offers: [
          {
            category: { id: food, name: 'Groceries' },
            reason: { by: 'keyword', keyword: 'konzum', own: false, rows: 0, right: 0 },
          },
        ],
        // A new ledger: nothing else can speak for a payee yet.
        ready: true,
      });
      await run(api, expect, [
        spent(1, 'KONZUM GAZORP 0000', '1.00', 'Groceries'),
        spent(2, 'KONZUM SQUANCH 0000', '2.00', 'Groceries'),
        spent(3, 'KONZUM WUBBA 0000', '3.00', 'Groceries'),
      ]);
      await run(api, expect, rows, statement(['Groceries']));
      expect(mark(await named(api, expect, 'KONZUM PLUMBUS 0000'))).toEqual({
        by: 'keyword',
        category: food,
        current: food,
      });
      // The same words fill a sheet's blank cell.
      await run(api, expect, [spent(13, 'KONZUM CROMULON 0000', '4.00')]);
      expect(mark(await named(api, expect, 'KONZUM CROMULON 0000'))).toMatchObject({
        by: 'keyword',
        category: food,
      });
    }
  ),

  scenario(
    'a sheet’s Other stays with its row and gets offers, and Uncategorized makes no category',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await run(api, expect, [spent(2, 'QUIMBY REPAIRS', '40.00', 'Upkeep')]);
      const rows = [
        spent(5, 'QUIMBY REPAIRS', '41.00', 'Other'),
        spent(6, 'FIRST TIME PLUMBUS', '7.00', 'Uncategorized'),
        spent(7, 'QUIMBY REPAIRS', '42.00', 'Uncategorized'),
        spent(8, 'CROMULON SEEDS', '43.00', 'Garden'),
      ];
      const preview = await run(api, expect, rows, { dry_run: true });
      expect(
        preview.filing.rows.map((row: Json) => [row.index, row.given, row.filed?.category.name])
      ).toEqual([
        [0, 'Other', undefined],
        [1, null, undefined],
        [2, null, 'Upkeep'],
      ]);
      expect(preview.filing.rows[0].offers[0].category.name).toBe('Upkeep');
      expect(preview.new_categories).toEqual(['Other', 'Garden']);
      await run(api, expect, rows);
      const filed = (await listTransactions(api, expect)).map((t) => [t.date, t.category_id]);
      const names = await rowsOf(api, expect, '/api/categories');
      const nameOf = (id: unknown) => names.find((c) => c.id === id)?.name ?? null;
      expect(
        Object.fromEntries(filed.map(([date, id]) => [String(date).slice(0, 10), nameOf(id)]))
      ).toEqual({
        '2026-11-02': 'Upkeep',
        '2026-11-05': 'Other',
        '2026-11-06': null,
        '2026-11-07': 'Upkeep',
        '2026-11-08': 'Garden',
      });
    }
  ),

  scenario(
    'a category picked on the preview wins over the app’s, is made when new, and is the person’s',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const garden = await addCategory(api, expect, 'Garden');
      await run(api, expect, [spent(2, 'KONOBA ZORBLATT', '18.40', 'Eating out')]);
      const rows = [
        spent(9, 'KONOBA ZORBLATT', '1.00', 'Other'),
        spent(10, 'PLUMBUS ONE', '2.00', 'Other'),
        spent(11, 'PLUMBUS TWO', '3.00', 'Other'),
        spent(12, 'PLUMBUS THREE', '4.00', 'Other'),
        spent(13, 'KONOBA ZORBLATT', '5.00', 'Other'),
        spent(14, 'PLUMBUS FOUR', '6.00', 'Other'),
      ];
      const guesses = statement(
        rows.map(() => ''),
        {
          approvedCategories: [],
          categoryChoices: [
            { id: garden },
            { name: 'Gadgets' },
            { id: eating, accepted: true },
            { id: 987654 },
            { none: true },
            { name: '  ' },
          ],
        }
      );
      const ran = await run(api, expect, rows, guesses);
      expect(ran).toMatchObject({
        imported: 6,
        without_category: 3,
        created_categories: ['Gadgets'],
      });
      const all = await listTransactions(api, expect);
      const at = (date: string) => all.find((t) => String(t.date).startsWith(date))!;
      expect(at('2026-11-09').category_id).toBe(garden);
      expect(mark(at('2026-11-09'))).toBeNull();
      expect(await categoryOf(api, expect, 'PLUMBUS ONE')).toBe('Gadgets');
      expect(mark(at('2026-11-10'))).toBeNull();
      expect(mark(at('2026-11-11'))).toEqual({ by: 'accepted', category: eating, current: eating });
      for (const day of ['12', '13', '14']) {
        expect(at(`2026-11-${day}`).category_id ?? null, day).toBeNull();
      }
      // The row's own cells are as the bank gave them, so the file is known when it comes again.
      expect(await run(api, expect, rows, statement(rows.map(() => '')))).toMatchObject({
        imported: 0,
        duplicates: 6,
      });
    }
  ),

  scenario(
    'a category named for an expense is an expense category, beside an income one of the name',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await addCategory(api, expect, 'Gifts', 'income');
      const rows = [spent(9, 'PLUMBUS ONE', '2.00', 'Other')];
      const choice = { approvedCategories: [], categoryChoices: [{ name: 'Gifts' }] };
      const preview = await run(api, expect, rows, statement([''], { ...choice, dry_run: true }));
      expect(preview.new_categories).toEqual(['Gifts']);
      expect(await run(api, expect, rows, statement([''], choice))).toMatchObject({
        imported: 1,
        without_category: 0,
        created_categories: ['Gifts'],
      });
      const categories = await rowsOf(api, expect, '/api/categories');
      const [filed] = await listTransactions(api, expect);
      expect(
        categories
          .filter((category) => category.name === 'Gifts')
          .map((category) => [category.type, category.id === filed!.category_id])
          .sort()
      ).toEqual([
        ['expense', true],
        ['income', false],
      ]);
    }
  ),

  scenario(
    'rows accepted together by one button never file the next one on their own',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const accepted = { id: eating, accepted: true };
      const three = [3, 4, 5].map((day) => spent(day, 'KONOBA ZORBLATT', `${day}.00`, 'Other'));
      const four = [spent(9, 'KONOBA ZORBLATT', '9.00', 'Other')];
      await run(
        api,
        expect,
        three,
        statement(['', '', ''], { categoryChoices: [accepted, accepted, accepted] })
      );
      const after = await run(api, expect, four, statement([''], { dry_run: true }));
      expect(after.filing.rows[0]).toMatchObject({
        filed: null,
        offers: [{ category: { id: eating }, reason: { by: 'history', rows: 3 } }],
      });
      // A second press agrees with the first.
      await run(api, expect, four, statement([''], { categoryChoices: [accepted] }));
      const next = [spent(12, 'KONOBA ZORBLATT', '12.00', 'Other')];
      const then = await run(api, expect, next, statement([''], { dry_run: true }));
      expect(then.filing.rows[0]).toMatchObject({ filed: { category: { id: eating } } });
    }
  ),

  scenario(
    'money lent is offered, never filed, and money in never by what was bought',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const loans = await addCategory(api, expect, 'Lent out');
      expectOk(
        expect,
        await api.put(`/api/categories/${loans}`, { holds_loans: true }),
        'PUT /api/categories/:id'
      );
      const clothes = await addCategory(api, expect, 'Clothes');
      await run(api, expect, [
        spent(2, 'ZED EXAMPLE', '50.00', 'Lent out'),
        spent(3, 'ZORBLATT BOUTIQUE', '80.00', 'Clothes'),
      ]);
      const back = ['2026-11-10', 'ZORBLATT BOUTIQUE', '80.00', '', 'Everyday', 'Income', ''];
      const preview = await run(api, expect, [spent(9, 'ZED EXAMPLE', '20.00'), back], {
        dry_run: true,
      });
      expect(preview.filing.rows).toMatchObject([
        { filed: null, offers: [{ category: { id: loans } }] },
        {
          filed: null,
          offers: [{ category: { id: clothes }, reason: { by: 'refund', rows: 1 } }],
        },
      ]);
    }
  ),

  scenario(
    'a category picked for a row that then waits at a balance check goes in with it',
    async (api, expect) => {
      const id = await added(api, expect, '/api/accounts', {
        ...accountBody('Everyday', 1000),
        starting_date: '2026-02-01',
      });
      const garden = await addCategory(api, expect, 'Garden');
      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors`, { as_of_date: '2026-11-30', balance: 1000 }),
        'POST /api/accounts/:id/anchors'
      );
      await run(
        api,
        expect,
        [spent(2, 'PLUMBUS ONE', '2.00', 'Other')],
        statement([''], { categoryChoices: [{ id: garden, accepted: true }], importId: 'waits' })
      );
      const waiting = await api.get('/api/transfer-reviews/checked-period');
      expectOk(expect, waiting, 'GET /api/transfer-reviews/checked-period');
      expectOk(
        expect,
        await api.post('/api/transfer-reviews/checked-period/import', {
          ids: [waiting.body.items[0].id],
          confirmCheckChange: true,
        }),
        'POST /api/transfer-reviews/checked-period/import'
      );
      expect(mark(await named(api, expect, 'PLUMBUS ONE'))).toEqual({
        by: 'accepted',
        category: garden,
        current: garden,
      });
    }
  ),

  scenario(
    'two rows left open are no sign of a move: they wait, as two under Other did',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const out = ['2026-08-17', 'ZORBLATT 77', '-60.00', 'Other', 'Everyday', 'Expense', ''];
      const into = ['2026-08-17', 'PLUMBUS 77', '60.00', 'Other', 'Pocket', 'Income', ''];
      const both = await run(api, expect, [out, into], statement(['', '']));
      const linkedAtOnce = both.linked;
      // The halves in two imports: the first is stored, open, when the second arrives.
      const later = [out, into].map((row) => ['2026-09-17', ...row.slice(1)]);
      await run(api, expect, [later[0]!], statement(['']));
      const second = await run(
        api,
        expect,
        [later[1]!],
        statement([''], { statementAccounts: ['Pocket'] })
      );
      expect([linkedAtOnce, second.linked]).toEqual([0, 0]);
    }
  ),

  scenario('an expense typed in the app is history too', async (api, expect) => {
    await account(api, expect, 'Everyday', 1000);
    const garden = await addCategory(api, expect, 'Garden');
    await added(
      api,
      expect,
      '/api/transactions',
      transactionForm({ description: 'Quimby Seeds', category_id: garden })
    );
    await run(api, expect, [spent(9, 'QUIMBY SEEDS 0042', '9.00')]);
    expect(await categoryOf(api, expect, 'QUIMBY SEEDS 0042')).toBe('Garden');
    expect(await categoryNames(api, expect)).toContain('Garden');
  }),
];
