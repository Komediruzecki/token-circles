import { addCategory, addTransaction, balanceOf, transactionForm } from '../helpers';
import { REMEMBERED_MESSAGES } from '../../rememberedSchema';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';
import { restoredAsIs } from './backup';
import { named } from './filedBy';

// The words and payees the app remembers when it files imported rows (shared/filing/remembered.ts):
// what they file, what stops a word, Use again, Ask me, removing, and how a category's delete,
// fold and rename carry them. Every name, amount and date is invented.

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };
const SHEET = { kind: 'google_sheet', ref: 'ledger' };

/** A sheet row of money out: blank category unless given. */
const spent = (day: number, description: string, category = '') => [
  `2026-11-${String(day).padStart(2, '0')}`,
  description,
  '-12.40',
  category,
  'Everyday',
  'Expense',
];

async function run(api: ContractApi, expect: Expect, rows: string[][], fields: Json = {}) {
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

async function lines(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/remembered');
  expectOk(expect, reply, 'GET /api/remembered');
  return reply.body as Json[];
}

/** The line of one of the person's own choices, by its text. */
async function choice(api: ContractApi, expect: Expect, text: string): Promise<Json | undefined> {
  return (await lines(api, expect)).find(
    (line) => line.section === 'choices' && line.text === text
  );
}

const remember = (api: ContractApi, expect: Expect, body: Json) =>
  added(api, expect, '/api/remembered', body);

/** The category and who filed it, for the one row named `description`. */
async function filing(api: ContractApi, expect: Expect, description: string) {
  const row = await named(api, expect, description);
  return { category_id: row.category_id ?? null, filed_by: row.filed_by ?? null };
}

const stoppedOf = (line: Json | undefined) =>
  line?.stopped
    ? {
        payee: line.stopped.payee,
        category_id: line.stopped.category_id,
        name: line.stopped.category_name,
      }
    : null;

/**
 * One import with a transfer the import links, and a row the person files against a word; then a
 * hand edit, a bulk edit and a typed-in row. What each answers, and how the accounts moved.
 */
async function savesOf(
  api: ContractApi,
  expect: Expect,
  tag: string,
  day: number,
  ids: { checking: number; jar: number; fun: number }
) {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  const before = [
    await balanceOf(api, expect, ids.checking),
    await balanceOf(api, expect, ids.jar),
  ];
  const imported = await api.post('/api/import/execute', {
    rows: [
      [date, `KONOBA VINO ${tag}`, '-12.40', 'Fun', 'Checking', 'Expense'],
      [date, `KONOBA LUNA ${tag}`, '-8.20', '', 'Checking', 'Expense'],
      [date, `KONOBA RIVA ${tag}`, '-6.10', '', 'Checking', 'Expense'],
      [date, 'Top up', '-40.00', 'Jar', 'Checking', 'Expense'],
      [date, 'Top up', '40.00', 'Checking', 'Jar', 'Income'],
    ],
    mapping: MAPPING,
    categoryTypes: { Checking: 'account', Jar: 'account' },
    defaultCurrency: 'EUR',
    source: SHEET,
  });
  const luna = await named(api, expect, `KONOBA LUNA ${tag}`);
  const riva = await named(api, expect, `KONOBA RIVA ${tag}`);
  const edited = await api.put(`/api/transactions/${luna.id}`, { category_id: ids.fun });
  const bulk = await api.put('/api/transactions/bulk', {
    ids: [riva.id],
    action: 'update',
    data: { category_id: ids.fun },
  });
  const typed = await api.post(
    '/api/transactions',
    transactionForm({ description: `Konoba Sol ${tag}`, category_id: ids.fun, date })
  );
  const after = [await balanceOf(api, expect, ids.checking), await balanceOf(api, expect, ids.jar)];
  const body = imported.body as Json;
  return {
    import: [imported.status, body.imported, body.linked, body.duplicates, body.skipped],
    edit: [edited.status, edited.body],
    bulk: [bulk.status, bulk.body],
    typed: [typed.status, typed.body?.category_id === ids.fun, typeof typed.body?.id],
    moved: after.map((balance, at) => Math.round((balance - before[at]!) * 100)),
  };
}

export const remembered = [
  scenario(
    'a word files the rows that hold it, a choice against it stops it, and Use again files again',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      const word = await remember(api, expect, {
        match: 'word',
        text: 'Konoba',
        category_id: eating,
      });

      expect(await choice(api, expect, 'konoba')).toMatchObject({
        id: word,
        profile_id: api.profile,
        match: 'word',
        direction: 'expense',
        action: 'file',
        category_id: eating,
        category_name: 'Eating out',
        rows: 0,
        stopped: null,
      });

      // Whole words only: "KONOBAR" is another word.
      await run(api, expect, [spent(2, 'KONOBA ZORBLATT ZAGREB'), spent(3, 'KONOBAR PLUMBUS')]);
      expect(await filing(api, expect, 'KONOBA ZORBLATT ZAGREB')).toEqual({
        category_id: eating,
        filed_by: 'word',
      });
      expect(await filing(api, expect, 'KONOBAR PLUMBUS')).toEqual({
        category_id: null,
        filed_by: null,
      });
      // The app's own filing counts in its rows, and stops nothing.
      expect(await choice(api, expect, 'konoba')).toMatchObject({
        rows: 1,
        last_date: '2026-11-02',
        stopped: null,
      });

      // Accepted with others by one button is the app's filing too: it stops nothing.
      await run(api, expect, [spent(4, 'KONOBA SOL')], {
        categoryChoices: [{ id: fun, accepted: true }],
      });
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();

      // The person puts one under another category on the preview: the word stops.
      await run(api, expect, [spent(5, 'KONOBA VINO 0042 ZAGREB')], {
        categoryChoices: [{ id: fun }],
      });
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toEqual({
        payee: 'Konoba Vino',
        category_id: fun,
        name: 'Fun',
      });
      await run(api, expect, [spent(6, 'KONOBA MORE')]);
      expect(await filing(api, expect, 'KONOBA MORE')).toEqual({
        category_id: null,
        filed_by: null,
      });

      // A second contradiction keeps the first.
      await run(api, expect, [spent(7, 'KONOBA LUNA', 'Fun')]);
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Vino');

      expectOk(
        expect,
        await api.patch(`/api/remembered/${word}`, { use_again: true }),
        'PATCH use_again'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      await run(api, expect, [spent(8, 'KONOBA STELLA')]);
      expect(await filing(api, expect, 'KONOBA STELLA')).toEqual({
        category_id: eating,
        filed_by: 'word',
      });

      // A sheet's own category is the person's: one under another category stops it again.
      await run(api, expect, [spent(9, 'KONOBA RIVA', 'Fun')]);
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Riva');
      // Saved again, it is a fresh choice: it files again.
      expect(
        await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating })
      ).toBe(word);
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
    }
  ),

  scenario(
    'a stop that cannot be written changes no answer: the import and every save go through',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      const jar = await account(api, expect, 'Jar', 0);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating });
      const ids = { checking, jar, fun };
      let broken;
      try {
        api.breakStops!(true);
        broken = await savesOf(api, expect, 'ALPHA', 2, ids);
      } finally {
        api.breakStops!(false);
      }
      // Nothing could be written: the word still files.
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      const working = await savesOf(api, expect, 'BETA', 3, ids);
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Vino Beta');
      expect(broken).toEqual(working);
      expect(working).toMatchObject({
        import: [200, 4, 1, 0, 0],
        edit: [200, { ok: true }],
        bulk: [200, { ok: true, updated: 1 }],
        moved: [-6670, 4000],
      });
    }
  ),

  scenario(
    'Use again keeps the payee that broke the word where the person put it',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const restaurants = await addCategory(api, expect, 'Restaurants');
      const equipment = await addCategory(api, expect, 'Equipment');
      const word = await remember(api, expect, {
        match: 'word',
        text: 'konoba',
        category_id: restaurants,
      });
      await run(api, expect, [
        spent(1, 'KONOBA RENT 0042', 'Equipment'),
        spent(8, 'KONOBA RENT 0043', 'Equipment'),
        spent(15, 'KONOBA RENT 0044', 'Equipment'),
      ]);
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Rent');

      const again = await api.patch(`/api/remembered/${word}`, { use_again: true });
      expectOk(expect, again, 'PATCH use_again');
      expect(again.body.kept).toMatchObject({ text: 'Konoba Rent', category_id: equipment });
      expect(await choice(api, expect, 'Konoba Rent')).toMatchObject({
        match: 'payee',
        action: 'file',
        category_id: equipment,
        rows: 3,
      });
      // The fourth goes where the person put the first three; the word files the rest.
      await run(api, expect, [spent(22, 'KONOBA RENT 0045'), spent(23, 'KONOBA MORE')]);
      expect(await filing(api, expect, 'KONOBA RENT 0045')).toEqual({
        category_id: equipment,
        filed_by: 'payee',
      });
      expect(await filing(api, expect, 'KONOBA MORE')).toEqual({
        category_id: restaurants,
        filed_by: 'word',
      });
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();

      // A payee the person has since moved to the word's category keeps nothing.
      await run(api, expect, [spent(24, 'KONOBA VINO', 'Equipment')]);
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Vino');
      const vino = await named(api, expect, 'KONOBA VINO');
      expectOk(
        expect,
        await api.put(`/api/transactions/${vino.id}`, { category_id: restaurants }),
        'PUT'
      );
      // Saving the word again clears the stop as Use again does.
      const saved = await api.post('/api/remembered', {
        match: 'word',
        text: 'konoba',
        category_id: restaurants,
      });
      expectOk(expect, saved, 'POST /api/remembered');
      expect(saved.body).toMatchObject({ id: word, kept: null });
      expect(await choice(api, expect, 'Konoba Vino')).toBeUndefined();

      // Forget, then Undo: the same word comes back, its stop with it.
      await run(api, expect, [spent(25, 'KONOBA SOLA', 'Equipment')]);
      const stopped = (await choice(api, expect, 'konoba'))!;
      expect(stoppedOf(stopped)?.payee).toBe('Konoba Sola');
      expectOk(expect, await api.delete(`/api/remembered/${word}`), 'DELETE');
      expectOk(
        expect,
        await api.post('/api/remembered', {
          match: 'word',
          text: stopped.pattern,
          direction: stopped.direction,
          category_id: stopped.category_id,
          stopped: stopped.stopped,
        }),
        'POST (undo)'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toEqual(stoppedOf(stopped));
    }
  ),

  scenario(
    'a payee goes to its category over a word, and Ask me leaves it open whatever else is sure',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const shopping = await addCategory(api, expect, 'Shopping');
      const konoba = await remember(api, expect, {
        match: 'word',
        text: 'konoba',
        category_id: eating,
      });
      await remember(api, expect, {
        match: 'payee',
        text: 'KONOBA ZORBLATT 0042 ZAGREB',
        category_id: shopping,
      });
      await run(api, expect, [
        spent(2, 'BAZAR PLUMBUS', 'Shopping'),
        spent(3, 'BAZAR PLUMBUS', 'Shopping'),
        spent(4, 'KONOBA ZORBLATT'),
      ]);
      expect(await filing(api, expect, 'KONOBA ZORBLATT')).toEqual({
        category_id: shopping,
        filed_by: 'payee',
      });
      const preview = async () => {
        const reply = await api.post('/api/import/execute', {
          rows: [spent(6, 'BAZAR PLUMBUS')],
          mapping: MAPPING,
          defaultCurrency: 'EUR',
          source: SHEET,
          dry_run: true,
        });
        expectOk(expect, reply, 'POST /api/import/execute (preview)');
        return (reply.body.filing.rows as Json[])[0];
      };
      // Its earlier rows file it by themselves.
      expect((await preview()).filed).toMatchObject({ category: { id: shopping } });

      const ask = await remember(api, expect, {
        match: 'payee',
        text: 'Bazar Plumbus',
        action: 'ask',
      });
      const row = await preview();
      expect(row).toMatchObject({ filed: null, ready: false });
      expect(row.offers[0]).toMatchObject({ category: { id: shopping } });

      const asked = await choice(api, expect, 'Bazar Plumbus');
      expect(asked).toMatchObject({
        id: ask,
        action: 'ask',
        category_id: null,
        rows: 2,
        categories: 1,
      });
      // The payee's own line takes it out of what the app reads from the rows.
      const fromRows = (await lines(api, expect)).filter((line) => line.section === 'rows');
      expect(fromRows.map((line) => line.text)).not.toContain('Bazar Plumbus');

      // Ask me is a payee's alone.
      const refused = await api.patch(`/api/remembered/${konoba}`, { action: 'ask' });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({ action: REMEMBERED_MESSAGES.askWord });
      // A payee goes to a category again.
      expectOk(
        expect,
        await api.patch(`/api/remembered/${ask}`, { category_id: eating }),
        'PATCH category'
      );
      expect(await choice(api, expect, 'Bazar Plumbus')).toMatchObject({
        action: 'file',
        category_id: eating,
        rows: 0,
      });
    }
  ),

  scenario(
    'removing a word leaves its rows as they are, and a hand edit against one stops it',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      const word = await remember(api, expect, {
        match: 'word',
        text: 'konoba',
        category_id: eating,
      });
      await run(api, expect, [spent(2, 'KONOBA ZORBLATT'), spent(3, 'KONOBA VINO')]);
      const before = await named(api, expect, 'KONOBA ZORBLATT');

      const removed = await api.delete(`/api/remembered/${word}`);
      expectOk(expect, removed, 'DELETE /api/remembered/:id');
      expect(await choice(api, expect, 'konoba')).toBeUndefined();
      expect((await api.delete(`/api/remembered/${word}`)).status).toBe(404);
      const after = await named(api, expect, 'KONOBA ZORBLATT');
      expect({
        category_id: after.category_id,
        filed_by: after.filed_by,
        filed_category_id: after.filed_category_id,
        filed_at: after.filed_at,
      }).toEqual({
        category_id: before.category_id,
        filed_by: 'word',
        filed_category_id: eating,
        filed_at: before.filed_at,
      });

      // A row the person had under another category before it was remembered again.
      const luna = await addTransaction(api, expect, {
        description: 'Konoba Luna',
        category_id: fun,
      });
      await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating });
      // A save that leaves the category as it was says nothing.
      expectOk(
        expect,
        await api.put(`/api/transactions/${luna}`, { category_id: fun, notes: 'lunch' }),
        'PUT note'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      // The person moves one of its rows by hand.
      const vino = await named(api, expect, 'KONOBA VINO');
      // Nor does a move to no category.
      expectOk(
        expect,
        await api.put(`/api/transactions/${vino.id}`, { category_id: null }),
        'PUT none'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      expectOk(
        expect,
        await api.put(`/api/transactions/${vino.id}`, { category_id: fun }),
        'PUT fun'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toEqual({
        payee: 'Konoba Vino',
        category_id: fun,
        name: 'Fun',
      });

      // Use again, then a row typed in under another category stops it too.
      const again = (await choice(api, expect, 'konoba'))!.id as number;
      expectOk(expect, await api.patch(`/api/remembered/${again}`, { use_again: true }), 'PATCH');
      await addTransaction(api, expect, { description: 'Konoba Sol', category_id: fun });
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Sol');

      // And the bulk bar, though not for a row it leaves where it was.
      expectOk(expect, await api.patch(`/api/remembered/${again}`, { use_again: true }), 'PATCH');
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', {
          ids: [luna],
          action: 'update',
          data: { category_id: fun },
        }),
        'PUT /api/transactions/bulk (unchanged)'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      const zorblatt = await named(api, expect, 'KONOBA ZORBLATT');
      expectOk(
        expect,
        await api.put('/api/transactions/bulk', {
          ids: [zorblatt.id],
          action: 'update',
          data: { category_id: fun },
        }),
        'PUT /api/transactions/bulk'
      );
      expect(stoppedOf(await choice(api, expect, 'konoba'))?.payee).toBe('Konoba Zorblatt');
    }
  ),

  scenario(
    'a word goes where its category goes: renamed, folded into another, or deleted with it',
    async (api, expect) => {
      const food = await addCategory(api, expect, 'Food');
      const own = await addCategory(api, expect, 'Groceries');
      const fun = await addCategory(api, expect, 'Fun');
      const market = await remember(api, expect, {
        match: 'word',
        text: 'market',
        category_id: own,
      });
      const party = await remember(api, expect, { match: 'word', text: 'party', category_id: fun });
      const ask = await remember(api, expect, {
        match: 'payee',
        text: 'Bazar Plumbus',
        action: 'ask',
      });
      // A word whose stop went to Fun.
      await addTransaction(api, expect, { description: 'Market Zorblatt', category_id: fun });
      expect(stoppedOf(await choice(api, expect, 'market'))).toEqual({
        payee: 'Market Zorblatt',
        category_id: fun,
        name: 'Fun',
      });

      expectOk(expect, await api.put(`/api/categories/${fun}`, { name: 'Outings' }), 'rename');
      expect(await choice(api, expect, 'party')).toMatchObject({ category_name: 'Outings' });
      expect(stoppedOf(await choice(api, expect, 'market'))?.name).toBe('Outings');

      // A word for Food that a row under the person's own Groceries stopped.
      await remember(api, expect, { match: 'word', text: 'mesnica', category_id: food });
      await addTransaction(api, expect, { description: 'Mesnica Dva', category_id: own });
      expect(stoppedOf(await choice(api, expect, 'mesnica'))?.category_id).toBe(own);

      // Resetting the categories folds the person's own Groceries into Food, which becomes it.
      expectOk(expect, await api.delete('/api/categories'), 'DELETE /api/categories');
      // The fold brings the word and where its contradiction went together: it files again.
      expect(stoppedOf(await choice(api, expect, 'mesnica'))).toBeNull();
      expect(await choice(api, expect, 'market')).toMatchObject({
        id: market,
        category_id: food,
        category_name: 'Groceries',
      });

      // Outings went with the reset: its word goes with it, and the stop forgets where it went.
      expect(await choice(api, expect, 'party')).toBeUndefined();
      expect(stoppedOf(await choice(api, expect, 'market'))).toEqual({
        payee: 'Market Zorblatt',
        category_id: null,
        name: null,
      });
      expect(await choice(api, expect, 'Bazar Plumbus')).toMatchObject({ id: ask, action: 'ask' });
      expect((await api.patch(`/api/remembered/${party}`, { use_again: true })).status).toBe(404);

      // A category deleted by hand takes its words with it, and a stop forgets it.
      const pantry = await addCategory(api, expect, 'Pantry');
      await remember(api, expect, { match: 'word', text: 'mlin', category_id: pantry });
      await remember(api, expect, { match: 'word', text: 'pekara', category_id: food });
      await addTransaction(api, expect, { description: 'Pekara Zorblatt', category_id: pantry });
      expect(stoppedOf(await choice(api, expect, 'pekara'))?.name).toBe('Pantry');
      expectOk(expect, await api.delete(`/api/categories/${pantry}`), 'DELETE category');
      expect(await choice(api, expect, 'mlin')).toBeUndefined();
      expect(stoppedOf(await choice(api, expect, 'pekara'))).toEqual({
        payee: 'Pekara Zorblatt',
        category_id: null,
        name: null,
      });
    }
  ),

  scenario(
    'a word never reaches another profile, and a combined view shows each profile’s own',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      await account(api.other, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      await addCategory(api.other, expect, 'Eating out');
      const word = await remember(api, expect, {
        match: 'word',
        text: 'konoba',
        category_id: eating,
      });

      await run(api.other, expect, [spent(2, 'KONOBA ZORBLATT')]);
      expect(await filing(api.other, expect, 'KONOBA ZORBLATT')).toEqual({
        category_id: null,
        filed_by: null,
      });
      expect((await lines(api.other, expect)).filter((line) => line.section === 'choices')).toEqual(
        []
      );
      const both = (await lines(api.household, expect)).filter(
        (line) => line.section === 'choices'
      );
      expect(both.map((line) => [line.text, line.profile_id])).toEqual([['konoba', api.profile]]);
      // Another profile's entry is not found on this one.
      expect((await api.other.delete(`/api/remembered/${word}`)).status).toBe(404);
      expect(
        (await api.rowOf(api.other.profile).patch(`/api/remembered/${word}`, { use_again: true }))
          .status
      ).toBe(404);
      expect(await choice(api, expect, 'konoba')).toBeDefined();
    }
  ),

  scenario(
    'a row imported again is a duplicate before it is filed: it files nothing and stops nothing',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      const sheet = [spent(2, 'KONOBA VINO', 'Fun'), spent(3, 'KONOBA ZORBLATT')];
      await run(api, expect, sheet);
      await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating });
      const again = await run(api, expect, sheet);
      expect(again.duplicates).toBe(2);
      expect(stoppedOf(await choice(api, expect, 'konoba'))).toBeNull();
      expect(await filing(api, expect, 'KONOBA ZORBLATT')).toEqual({
        category_id: null,
        filed_by: null,
      });
      expect(await filing(api, expect, 'KONOBA VINO')).toEqual({
        category_id: fun,
        filed_by: null,
      });
    }
  ),

  scenario(
    'Add a word shows the earlier rows it would match before it is saved',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      await run(api, expect, [
        spent(2, 'KONOBA ZORBLATT', 'Eating out'),
        spent(3, 'KONOBA ZORBLATT', 'Eating out'),
        spent(4, 'KONOBA VINO', 'Fun'),
        spent(5, 'KONOBAR PLUMBUS', 'Fun'),
        spent(6, 'KONOBA LUNA'),
      ]);
      const reply = await api.post('/api/remembered/preview', {
        text: 'Konoba',
        direction: 'expense',
        category_id: eating,
      });
      expectOk(expect, reply, 'POST /api/remembered/preview');
      expect(reply.body).toEqual({
        pattern: 'konoba',
        direction: 'expense',
        under: 2,
        elsewhere: [{ category_id: fun, category_name: 'Fun', rows: 1 }],
        without: 1,
        examples: [
          { date: '2026-11-04', payee: 'Konoba Vino', category_id: fun, category_name: 'Fun' },
        ],
        last_date: '2026-11-06',
        taken: null,
      });
      // Nothing is remembered by looking.
      expect(await choice(api, expect, 'konoba')).toBeUndefined();

      const refused = await api.post('/api/remembered', {
        match: 'word',
        text: 'card payment',
        category_id: eating,
      });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({ text: REMEMBERED_MESSAGES.word });
      const noCategory = await api.post('/api/remembered', { match: 'word', text: 'konoba' });
      expect(noCategory.body.fields).toEqual({ category_id: REMEMBERED_MESSAGES.category });
      const foreign = await api.other.post('/api/remembered', {
        match: 'word',
        text: 'konoba',
        category_id: eating,
      });
      expect(foreign.body.fields).toEqual({ category_id: REMEMBERED_MESSAGES.category });

      // Saved twice at the same moment, as two devices would, it is one word, and both land.
      const both = await Promise.all([
        api.post('/api/remembered', { match: 'word', text: 'plumbus', category_id: eating }),
        api.post('/api/remembered', { match: 'word', text: 'Plumbus', category_id: eating }),
      ]);
      expect(both.map((reply) => reply.status)).toEqual([200, 200]);
      expect(both[0]!.body.id).toBe(both[1]!.body.id);

      // Saved twice, it is one word: the second save takes the new category.
      const first = await remember(api, expect, {
        match: 'word',
        text: 'konoba',
        category_id: eating,
      });
      const second = await remember(api, expect, {
        match: 'word',
        text: 'KONOBA',
        category_id: fun,
      });
      expect(second).toBe(first);
      const words = (await lines(api, expect)).filter(
        (line) => line.section === 'choices' && line.text === 'konoba'
      );
      expect(words).toEqual([expect.objectContaining({ id: first, category_id: fun, rows: 1 })]);
      const again = await api.post('/api/remembered/preview', { text: 'konoba', category_id: fun });
      expect(again.body.taken).toEqual({ id: first, category_id: fun });

      // The Auto-categorize dialog's routes never see a remembered word or payee.
      const ask = await remember(api, expect, {
        match: 'payee',
        text: 'Bazar Plumbus',
        action: 'ask',
      });
      expect((await api.get('/api/categories/mappings')).body).toEqual([]);
      expect((await api.delete(`/api/categories/mappings/${first}`)).status).toBe(404);
      expect((await api.delete(`/api/categories/mappings/${ask}`)).status).toBe(404);
      expect(await choice(api, expect, 'konoba')).toBeDefined();
    }
  ),

  scenario(
    'a backup that names a word twice, or an action the app does not know, is refused whole',
    async (api, expect) => {
      const eating = await addCategory(api, expect, 'Eating out');
      await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating });
      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body as Json;
      const [word] = (file.categoryMappings as Json[]).filter((row) => row.match === 'word');
      const refusals: [string, Json[]][] = [
        ['twice', [...file.categoryMappings, { ...word, id: Number(word.id) + 1000 }]],
        ['action', [{ ...word, action: 'sometimes' }]],
      ];
      for (const [what, categoryMappings] of refusals) {
        const reply = await api.unscoped.post('/api/import', { ...file, categoryMappings });
        expect(reply.status, what).toBe(422);
        expect(JSON.stringify(reply.body), what).toContain('categoryMappings[');
      }
      // Nothing was restored: the word is there once, as it was.
      const words = (await lines(api, expect)).filter((line) => line.section === 'choices');
      expect(words.map((line) => line.text)).toEqual(['konoba']);
    }
  ),

  scenario(
    'a backup restores the words, their stops and Ask me as they were',
    async (api, expect) => {
      await account(api, expect, 'Everyday', 1000);
      const eating = await addCategory(api, expect, 'Eating out');
      const fun = await addCategory(api, expect, 'Fun');
      await remember(api, expect, { match: 'word', text: 'konoba', category_id: eating });
      await remember(api, expect, { match: 'word', text: 'pekara', category_id: eating });
      await remember(api, expect, { match: 'payee', text: 'Bazar Plumbus', action: 'ask' });
      await addTransaction(api, expect, { description: 'Konoba Vino', category_id: fun });
      const shape = (all: Json[]) =>
        all
          .filter((line) => line.section === 'choices')
          .map((line) => [
            line.text,
            line.match,
            line.action,
            line.category_name,
            stoppedOf(line)?.payee ?? null,
            stoppedOf(line)?.name ?? null,
          ]);
      const before = shape(await lines(api, expect));
      expect(before).toEqual([
        ['konoba', 'word', 'file', 'Eating out', 'Konoba Vino', 'Fun'],
        ['pekara', 'word', 'file', 'Eating out', null, null],
        ['Bazar Plumbus', 'payee', 'ask', null, null, null],
      ]);
      const restored = await restoredAsIs(api, expect);
      expect(shape(await lines(restored, expect))).toEqual(before);
      // After the restore the stopped word still files nothing, and the live one files.
      await run(restored, expect, [spent(2, 'KONOBA MORE'), spent(3, 'PEKARA ZORBLATT')]);
      expect((await filing(restored, expect, 'KONOBA MORE')).filed_by).toBeNull();
      expect((await filing(restored, expect, 'PEKARA ZORBLATT')).filed_by).toBe('word');
    }
  ),
];
