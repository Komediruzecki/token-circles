import { autoDetectMapping } from '../../importMapping';
import { processFiles } from '../../bankImport/process';
import { addCategory, listTransactions, rowsOf, transactionForm } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account, accountBody } from './accounts';
import { profileList } from './profiles';

// Who filed a row under its category, the app or the person (shared/filedBy.ts). A row the app
// files by a word of the person's bank rules is recorded as the app's, and stays so until they name
// a category, the same one included. Every name, amount and date is invented.

/** Date, description, amount, category, means of payment, type. */
const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };

/** Words the person added to the bank rules: each files a row without earlier rows to back it. */
const WORDS = {
  version: 1,
  mode: 'extend',
  baseGroup: 'croatian',
  categoryRules: [
    { category: 'Snacks', keywords: ['zorblatt'] },
    { category: 'Provisions', keywords: ['market', 'guessed', 'changed since', 'top up out'] },
    { category: 'Refunds', keywords: ['top up in', 'till 12'] },
    { category: 'Groceries', keywords: ['left alone', 'confirmed'] },
    { category: 'Garden', keywords: ['seeds'] },
  ],
  transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
};

export async function saveWords(api: ContractApi, expect: Expect, spec: Json = WORDS) {
  expectOk(expect, await api.put('/api/import-rules', spec), 'PUT /api/import-rules');
}

const statementSource = { kind: 'csv', ref: 'statement.csv', statement: true };

/**
 * Statement rows as the Import page sends them: `guesses` is what the keyword rules made of each
 * row's category (processFiles categoryGuesses), with WORDS saved.
 */
async function runStatement(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  guesses: (string | null)[] | undefined,
  fields: Record<string, unknown> = {}
): Promise<Json> {
  if (guesses) await saveWords(api, expect);
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: MAPPING,
    defaultCurrency: 'EUR',
    source: statementSource,
    statementAccounts: rows.map((row) => row[4]),
    ...(guesses ? { categoryGuesses: guesses } : {}),
    ...fields,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

const MARKET = ['2026-03-02', 'MARKET 12', '-18.40', 'Provisions', 'Everyday', 'Expense'];

/** One row a word filed under Provisions, a category the profile has. Answers both ids. */
async function filedRow(api: ContractApi, expect: Expect) {
  await account(api, expect, 'Everyday', 1000);
  const provisions = await addCategory(api, expect, 'Provisions');
  await runStatement(api, expect, [MARKET], ['Provisions']);
  const row = await named(api, expect, 'MARKET 12');
  expect(mark(row)).toEqual({ by: 'word', category: provisions, current: provisions });
  return { id: row.id as number, provisions, at: row.filed_at as string };
}

export async function named(api: ContractApi, expect: Expect, description: string): Promise<Json> {
  const found = (await listTransactions(api, expect)).filter((t) => t.description === description);
  expect(found, `one transaction named ${description}`).toHaveLength(1);
  return found[0];
}

/** What a row says about who filed it: null for the person's. */
export function mark(row: Json): Json {
  if ((row.filed_by ?? null) === null) {
    // The three go together: none, or all of them.
    return row.filed_category_id || row.filed_at ? 'half cleared' : null;
  }
  return { by: row.filed_by, category: row.filed_category_id, current: row.category_id };
}

async function markOf(api: ContractApi, expect: Expect, id: number): Promise<Json> {
  const reply = await api.get(`/api/transactions/${id}`);
  expectOk(expect, reply, `GET /api/transactions/${id}`);
  return mark(reply.body);
}

async function put(api: ContractApi, expect: Expect, id: number, body: Json): Promise<void> {
  expectOk(expect, await api.put(`/api/transactions/${id}`, body), 'PUT /api/transactions/:id');
}

/**
 * The two halves of a move, three days apart, both filed by a word. Their text names a transfer,
 * so the pair waits in the transfers to check, and links on its own when nearer.
 */
const MOVE = [
  ['2026-08-17', 'TOP UP OUT 77', '-60.00', 'Provisions', 'Everyday', 'Expense'],
  ['2026-08-20', 'TOP UP IN 77', '60.00', 'Refunds', 'Pocket', 'Income'],
];

async function unlink(api: ContractApi, expect: Expect, id: number): Promise<number> {
  const split = await api.post(`/api/transactions/${id}/unlink`, {});
  expectOk(expect, split, 'POST /api/transactions/:id/unlink');
  return split.body.rebuilt_transaction_id as number;
}

const REVOLUT_HEADER =
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

export const filedBy = [
  scenario(
    'a statement row the app files is recorded as the app’s, and one it does not is left open',
    async (api, expect) => {
      await saveWords(api, expect);
      await account(api, expect, 'Revolut', 1000);
      const lines = [
        'CARD_PAYMENT,Current,2026-03-02 09:12:00,2026-03-02 09:12:01,Zorblatt Kiosk 4,-3.10,0.00,EUR,COMPLETED,996.90',
        'CARD_PAYMENT,Current,2026-03-03 09:12:00,2026-03-03 09:12:01,Quimby Repairs,-40.00,0.00,EUR,COMPLETED,956.90',
      ];
      const bytes = new TextEncoder().encode([REVOLUT_HEADER, ...lines].join('\n'));
      const read = await processFiles(
        [{ filename: 'statement.csv', bytes, targetAccount: 'Revolut' }],
        { categoryRules: [{ category: 'Snacks', keywords: ['zorblatt'] }] }
      );
      expect(read.categoryGuesses).toEqual(['Snacks', '']);
      const reply = await api.post('/api/import/execute', {
        rows: read.rows,
        mapping: autoDetectMapping(read.headers),
        sourceRows: read.sourceRows,
        occurrences: read.occurrences,
        statementAccounts: read.statementAccounts,
        statementBanks: read.statementBanks,
        categoryGuesses: read.categoryGuesses,
        defaultCurrency: 'EUR',
        source: statementSource,
      });
      expectOk(expect, reply, 'POST /api/import/execute');

      // Snacks is made by the import, so its id is found as the row is written.
      const snacks = (await rowsOf(api, expect, '/api/categories')).find(
        (c) => c.name === 'Snacks'
      );
      expect(mark(await named(api, expect, 'Zorblatt Kiosk 4'))).toEqual({
        by: 'word',
        category: snacks!.id,
        current: snacks!.id,
      });
      // No rule matched: the row has no category, not Other, though its cell says so.
      const repairs = await named(api, expect, 'Quimby Repairs');
      expect(repairs.category_id ?? null).toBeNull();
      expect(mark(repairs)).toBeNull();
      expect(reply.body).toMatchObject({ imported: 2, without_category: 1 });
      const names = (await rowsOf(api, expect, '/api/categories')).map((c) => c.name);
      expect(names).not.toContain('Other');
    }
  ),
  scenario(
    'an expense whose best rule names an income category is offered the next rule’s, or nothing',
    async (api, expect) => {
      await account(api, expect, 'Revolut', 1000);
      await addCategory(api, expect, 'Salary', 'income');
      const groceries = await addCategory(api, expect, 'Groceries');
      // The built-in rules: 'isplata plaće' (Salary) is longer than 'konzum' (Groceries).
      const lines = [
        'TRANSFER,Current,2026-03-02 09:12:00,2026-03-02 09:12:01,Storno isplata plaće Quimby,-40.00,0.00,EUR,COMPLETED,960.00',
        'CARD_PAYMENT,Current,2026-03-03 09:12:00,2026-03-03 09:12:01,Storno isplata plaće Konzum 7,-3.10,0.00,EUR,COMPLETED,956.90',
      ];
      const bytes = new TextEncoder().encode([REVOLUT_HEADER, ...lines].join('\n'));
      const read = await processFiles(
        [{ filename: 'statement.csv', bytes, targetAccount: 'Revolut' }],
        { categories: await rowsOf(api, expect, '/api/categories') }
      );
      expect(read.categoryGuesses).toEqual(['', 'Groceries']);
      const body = {
        rows: read.rows,
        mapping: autoDetectMapping(read.headers),
        sourceRows: read.sourceRows,
        occurrences: read.occurrences,
        statementAccounts: read.statementAccounts,
        statementBanks: read.statementBanks,
        categoryGuesses: read.categoryGuesses,
        defaultCurrency: 'EUR',
        source: statementSource,
      };
      const preview = await api.post('/api/import/execute?dry_run=1', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute, a dry run');
      expect(preview.body.filing.rows).toMatchObject([
        { filed: null, offers: [] },
        { filed: null, offers: [{ category: { id: groceries }, reason: { by: 'keyword' } }] },
      ]);
      expectOk(expect, await api.post('/api/import/execute', body), 'POST /api/import/execute');

      // No row of the person's backs the keyword yet, so both stay open, and nobody filed them.
      for (const text of ['Storno isplata plaće Quimby', 'Storno isplata plaće Konzum 7']) {
        const row = await named(api, expect, text);
        expect(row.category_id ?? null, text).toBeNull();
        expect(mark(row), text).toBeNull();
      }
    }
  ),
  scenario(
    'only a row that still names the category the rules gave it is the app’s; every other is the person’s',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const provisions = await addCategory(api, expect, 'Provisions');
      await addCategory(api, expect, 'Garden');
      const row = (description: string, category: string) => [
        '2026-03-02',
        description,
        '-5.00',
        category,
        'Everyday',
        'Expense',
      ];
      // A sheet's row names the same category, and says nothing of a guess.
      await runStatement(api, expect, [row('SHEET ROW', 'Provisions')], undefined, {
        source: { kind: 'google_sheet', ref: 'ledger' },
      });
      await runStatement(
        api,
        expect,
        [
          row('GUESSED ONE', 'Provisions'),
          row('GUESSED TWO', ' provisions '),
          row('CHANGED SINCE', 'Garden'),
          row('OWN CATEGORY', 'Garden'),
          row('NO CATEGORY', ''),
        ],
        ['Provisions', 'Provisions', 'Provisions', null, 'Provisions']
      );
      const guessed = await named(api, expect, 'GUESSED ONE');
      expect(mark(guessed)).toEqual({
        by: 'word',
        category: provisions,
        current: provisions,
      });
      const two = await named(api, expect, 'GUESSED TWO');
      expect(mark(two)).toEqual(mark(guessed));
      // One import, one time: its filings can be found together.
      expect(Number.isFinite(Date.parse(guessed.filed_at))).toBe(true);
      expect(two.filed_at).toBe(guessed.filed_at);
      for (const description of ['SHEET ROW', 'CHANGED SINCE', 'OWN CATEGORY', 'NO CATEGORY']) {
        expect(mark(await named(api, expect, description)), description).toBeNull();
      }
    }
  ),

  scenario(
    'an import nobody chose a category for in the preview keeps the row, and files nothing',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      // Provisions is not approved: the row comes in with no category, so there is no filing.
      await runStatement(api, expect, [MARKET], ['Provisions'], { approvedCategories: [] });
      const row = await named(api, expect, 'MARKET 12');
      expect(row.category_id ?? null).toBeNull();
      expect(mark(row)).toBeNull();
    }
  ),

  scenario(
    'naming a category makes the row the person’s, the one the app chose included',
    async (api, expect) => {
      const { id, provisions } = await filedRow(api, expect);
      const garden = await addCategory(api, expect, 'Garden');
      const app = { by: 'word', category: provisions, current: provisions };

      // A note says nothing about the category.
      await put(api, expect, id, { notes: 'for the picnic' });
      expect(await markOf(api, expect, id)).toEqual(app);

      // The same category picked: confirmed.
      await put(api, expect, id, { category_id: provisions });
      expect(await markOf(api, expect, id)).toBeNull();
      const kept = await api.get(`/api/transactions/${id}`);
      expect(kept.body).toMatchObject({ category_id: provisions, notes: 'for the picnic' });

      // Another one, and then back to the app's: still theirs.
      const OTHER = ['2026-03-05', 'MARKET 13', '-9.00', 'Provisions', 'Everyday', 'Expense'];
      await runStatement(api, expect, [OTHER], ['Provisions']);
      const second = (await named(api, expect, 'MARKET 13')).id as number;
      // Filed by the row just confirmed, which has the same payee.
      expect(await markOf(api, expect, second)).toEqual({ ...app, by: 'history' });
      await put(api, expect, second, { category_id: garden });
      expect(await markOf(api, expect, second)).toBeNull();
      await put(api, expect, second, { category_id: provisions });
      expect(await markOf(api, expect, second)).toBeNull();
    }
  ),

  scenario(
    'the bulk bar, an applied mapping and a recorded loan make a row the person’s too',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const provisions = await addCategory(api, expect, 'Provisions');
      const names = ['MARKET A', 'MARKET B', 'MARKET C', 'MARKET D'];
      await runStatement(
        api,
        expect,
        names.map((name, i) => [
          `2026-03-0${i + 2}`,
          name,
          '-5.00',
          'Provisions',
          'Everyday',
          'Expense',
        ]),
        names.map(() => 'Provisions')
      );
      const ids = new Map<string, number>();
      for (const name of names) {
        const row = await named(api, expect, name);
        expect(mark(row), name).toEqual({
          by: 'word',
          category: provisions,
          current: provisions,
        });
        ids.set(name, row.id as number);
      }
      const bulk = (transaction_ids: number[], updates: Json) =>
        api.put('/api/transactions/bulk', {
          ids: transaction_ids,
          action: 'update',
          data: updates,
        });

      const noted = await bulk([ids.get('MARKET A')!], { notes: 'seen' });
      expectOk(expect, noted, 'PUT /api/transactions/bulk (notes)');
      expect(await markOf(api, expect, ids.get('MARKET A')!)).not.toBeNull();
      const filed = await bulk([ids.get('MARKET A')!], { category_id: provisions });
      expectOk(expect, filed, 'PUT /api/transactions/bulk (category)');
      expect(await markOf(api, expect, ids.get('MARKET A')!)).toBeNull();

      const applied = await api.post('/api/categories/apply-mappings', {
        mappings: [{ transaction_id: ids.get('MARKET B'), category_id: provisions }],
      });
      expectOk(expect, applied, 'POST /api/categories/apply-mappings');
      expect(await markOf(api, expect, ids.get('MARKET B')!)).toBeNull();

      const lent = await api.post('/api/transactions/mark-loan', {
        ids: [ids.get('MARKET C')],
        person_name: 'Zed Example',
      });
      expectOk(expect, lent, 'POST /api/transactions/mark-loan');
      expect(await markOf(api, expect, ids.get('MARKET C')!)).toBeNull();

      // The row nobody touched is still the app's.
      expect(await markOf(api, expect, ids.get('MARKET D')!)).not.toBeNull();
    }
  ),

  scenario('an entry someone adds is theirs, whatever its body says', async (api, expect) => {
    const provisions = await addCategory(api, expect, 'Provisions');
    const claims = { filed_by: 'word', filed_category_id: provisions, filed_at: '2026-03-02' };
    const id = await added(
      api,
      expect,
      '/api/transactions',
      transactionForm({ category_id: provisions, ...claims })
    );
    expect(await markOf(api, expect, id)).toBeNull();
    // Nor can an edit claim it.
    await put(api, expect, id, { notes: 'mine', ...claims });
    expect(await markOf(api, expect, id)).toBeNull();
  }),

  scenario(
    'a category folded into another takes the app’s rows along, and a deleted one leaves none',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      // Reset folds a Groceries of the person's own into Food, which it renames to Groceries.
      const food = await addCategory(api, expect, 'Food');
      const own = await addCategory(api, expect, 'Groceries');
      const garden = await addCategory(api, expect, 'Garden');
      const row = (description: string, category: string) => [
        '2026-03-02',
        description,
        '-5.00',
        category,
        'Everyday',
        'Expense',
      ];
      await runStatement(
        api,
        expect,
        [row('LEFT ALONE', 'Groceries'), row('CONFIRMED', 'Groceries'), row('SEEDS', 'Garden')],
        ['Groceries', 'Groceries', 'Garden']
      );
      const confirmed = (await named(api, expect, 'CONFIRMED')).id as number;
      await put(api, expect, confirmed, { category_id: own });

      expectOk(expect, await api.delete(`/api/categories/${garden}`), 'DELETE /api/categories/:id');
      const seeds = await named(api, expect, 'SEEDS');
      expect(seeds.category_id ?? null).toBeNull();
      expect(mark(seeds)).toBeNull();

      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');
      expect(mark(await named(api, expect, 'LEFT ALONE'))).toEqual({
        by: 'word',
        category: food,
        current: food,
      });
      const theirs = await named(api, expect, 'CONFIRMED');
      expect(theirs.category_id).toBe(food);
      expect(mark(theirs)).toBeNull();
    }
  ),

  scenario(
    'a row linked as a transfer is nobody’s filing, and unlinking puts back who filed both rows',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const provisions = await addCategory(api, expect, 'Provisions');
      const refunds = await addCategory(api, expect, 'Refunds', 'income');
      expect(
        await runStatement(api, expect, MOVE, ['Provisions', 'Refunds'], { importId: 'filed-move' })
      ).toMatchObject({ imported: 2, linked: 0, to_check: 1 });
      const out = await named(api, expect, 'TOP UP OUT 77');
      expect(mark(out)).toEqual({ by: 'word', category: provisions, current: provisions });

      const waiting = await api.get('/api/transfer-reviews');
      expectOk(expect, waiting, 'GET /api/transfer-reviews');
      expectOk(
        expect,
        await api.post(`/api/transfer-reviews/${waiting.body.items[0].id}/decide`, {
          action: 'link',
        }),
        'link the pair'
      );
      const [transfer] = await listTransactions(api, expect);
      expect(transfer).toMatchObject({ type: 'transfer' });
      expect(transfer.category_id ?? null).toBeNull();
      expect(mark(transfer)).toBeNull();

      await unlink(api, expect, transfer.id);
      const back = await named(api, expect, 'TOP UP OUT 77');
      expect(mark(back)).toEqual({ by: 'word', category: provisions, current: provisions });
      expect(back.filed_at).toBe(out.filed_at);
      const second = await named(api, expect, 'TOP UP IN 77');
      expect(mark(second)).toEqual({ by: 'word', category: refunds, current: refunds });
      expect(second.filed_at).toBe(out.filed_at);
    }
  ),

  scenario(
    'the scan of stored rows links two the app filed as nobody’s, and unlinking puts them back',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const provisions = await addCategory(api, expect, 'Provisions');
      const refunds = await addCategory(api, expect, 'Refunds', 'income');
      const near = MOVE.map((row) => ['2026-08-17', ...row.slice(1)]);
      expect(
        await runStatement(api, expect, near, ['Provisions', 'Refunds'], {
          handling: { mirroredMoves: 'keep-both' },
        })
      ).toMatchObject({ imported: 2, linked: 0 });

      const scanned = await api.post('/api/transfer-reviews/scan', {});
      expectOk(expect, scanned, 'POST /api/transfer-reviews/scan');
      expect(scanned.body).toMatchObject({ linked: 1 });
      const [transfer] = await listTransactions(api, expect);
      expect(transfer).toMatchObject({ type: 'transfer' });
      expect(mark(transfer)).toBeNull();

      await unlink(api, expect, transfer.id);
      expect(mark(await named(api, expect, 'TOP UP OUT 77'))).toEqual({
        by: 'word',
        category: provisions,
        current: provisions,
      });
      expect(mark(await named(api, expect, 'TOP UP IN 77'))).toEqual({
        by: 'word',
        category: refunds,
        current: refunds,
      });
    }
  ),

  scenario(
    'a category the person gave a row before it was linked comes back as theirs',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const provisions = await addCategory(api, expect, 'Provisions');
      await addCategory(api, expect, 'Refunds', 'income');
      await runStatement(api, expect, MOVE, ['Provisions', 'Refunds']);
      const out = await named(api, expect, 'TOP UP OUT 77');
      await put(api, expect, out.id, { category_id: provisions });
      const waiting = await api.get('/api/transfer-reviews');
      expectOk(
        expect,
        await api.post(`/api/transfer-reviews/${waiting.body.items[0].id}/decide`, {
          action: 'link',
        }),
        'link the pair'
      );
      const [transfer] = await listTransactions(api, expect);
      await unlink(api, expect, transfer.id);
      const back = await named(api, expect, 'TOP UP OUT 77');
      expect(back.category_id).toBe(provisions);
      expect(mark(back)).toBeNull();
    }
  ),

  scenario(
    'a second row whose category changed before it was linked comes back under the new one',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const presents = await addCategory(api, expect, 'Presents', 'income');
      await runStatement(api, expect, MOVE, ['Provisions', 'Refunds']);
      const second = await named(api, expect, 'TOP UP IN 77');
      await put(api, expect, second.id, { category_id: presents });
      const waiting = await api.get('/api/transfer-reviews');
      expectOk(
        expect,
        await api.post(`/api/transfer-reviews/${waiting.body.items[0].id}/decide`, {
          action: 'link',
        }),
        'link the pair'
      );
      const [transfer] = await listTransactions(api, expect);
      await unlink(api, expect, transfer.id);
      const back = await named(api, expect, 'TOP UP IN 77');
      expect(back.category_id).toBe(presents);
      expect(mark(back)).toBeNull();
    }
  ),

  scenario(
    'undoing the import that linked into a row the app filed gives the row its filing back',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const provisions = await addCategory(api, expect, 'Provisions');
      await runStatement(api, expect, [MOVE[0]!], ['Provisions'], { importId: 'filed-first' });
      const out = await named(api, expect, 'TOP UP OUT 77');
      // The other half arrives a day later with the next statement, and links on its own.
      const half = ['2026-08-18', 'TOP UP IN 77', '60.00', '', 'Pocket', 'Income'];
      expect(
        await runStatement(api, expect, [half], [''], { importId: 'filed-second' })
      ).toMatchObject({ imported: 0, linked: 1 });
      const [transfer] = await listTransactions(api, expect);
      expect(transfer).toMatchObject({ id: out.id, type: 'transfer' });
      expect(mark(transfer)).toBeNull();

      const logged = await api.post('/api/import-logs', {
        import_id: 'filed-second',
        source: 'second.csv',
        imported: 0,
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
      const back = await named(api, expect, 'TOP UP OUT 77');
      expect(mark(back)).toEqual({ by: 'word', category: provisions, current: provisions });
      expect(back.filed_at).toBe(out.filed_at);
    }
  ),

  scenario(
    'two halves one import links keep who filed them for unlinking, a category it made included',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await added(api, expect, '/api/accounts', accountBody('Pocket', 0));
      const same = MOVE.map((row) => ['2026-08-17', ...row.slice(1)]);
      const market = ['2026-08-19', 'MARKET 12', '-4.00', 'Provisions', 'Everyday', 'Expense'];
      const till = ['2026-08-19', 'TILL 12', '4.10', 'Refunds', 'Everyday', 'Income'];
      expect(
        await runStatement(
          api,
          expect,
          [...same, market, till],
          ['Provisions', 'Refunds', 'Provisions', 'Refunds']
        )
      ).toMatchObject({ imported: 3, linked: 1 });
      const transfer = (await listTransactions(api, expect)).find((t) => t.type === 'transfer')!;
      expect(mark(transfer)).toBeNull();
      await unlink(api, expect, transfer.id);
      const provisions = (await named(api, expect, 'MARKET 12')).category_id as number;
      const refunds = (await named(api, expect, 'TILL 12')).category_id as number;
      expect(mark(await named(api, expect, 'TOP UP OUT 77'))).toEqual({
        by: 'word',
        category: provisions,
        current: provisions,
      });
      expect(mark(await named(api, expect, 'TOP UP IN 77'))).toEqual({
        by: 'word',
        category: refunds,
        current: refunds,
      });
    }
  ),

  scenario(
    'a row that waited at a balance check is still the app’s filing once it is imported',
    async (api, expect) => {
      const id = await added(api, expect, '/api/accounts', {
        ...accountBody('Everyday', 1000),
        starting_date: '2026-02-01',
      });
      const provisions = await addCategory(api, expect, 'Provisions');
      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors`, { as_of_date: '2026-03-31', balance: 1000 }),
        'POST /api/accounts/:id/anchors'
      );
      await runStatement(api, expect, [MARKET], ['Provisions'], { importId: 'filed-waits' });
      expect(await listTransactions(api, expect), 'the row waits').toEqual([]);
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
      expect(mark(await named(api, expect, 'MARKET 12'))).toEqual({
        by: 'word',
        category: provisions,
        current: provisions,
      });
    }
  ),

  scenario(
    'a backup carries who filed a row, and one from before it does restores the rows as the person’s',
    async (api, expect) => {
      const { id, provisions, at } = await filedRow(api, expect);
      const mine = await added(
        api,
        expect,
        '/api/transactions',
        transactionForm({ description: 'Typed in', category_id: provisions })
      );
      expect(await markOf(api, expect, mine)).toBeNull();
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      const restore = async (from: Json): Promise<ContractApi> => {
        expectOk(expect, await api.unscoped.post('/api/import', from), 'POST /api/import');
        const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
        return api.as(me.id as number);
      };

      const back = await restore(file);
      const row = await named(back, expect, 'MARKET 12');
      const category = (await rowsOf(back, expect, '/api/categories')).find(
        (c) => c.name === 'Provisions'
      )!.id as number;
      // The category has a new id in D1, and the row's two ids moved to it together.
      expect(mark(row)).toEqual({ by: 'word', category, current: category });
      expect(row.filed_at).toBe(at);
      expect(mark(await named(back, expect, 'Typed in'))).toBeNull();

      for (const t of file.transactions as Json[]) {
        if (t.id === id) expect(t.filed_by).toBe('word');
        delete t.filed_by;
        delete t.filed_category_id;
        delete t.filed_at;
      }
      const older = await restore(file);
      const old = await named(older, expect, 'MARKET 12');
      expect(old.category_id).toEqual(expect.any(Number));
      expect(mark(old)).toBeNull();
    }
  ),
];
