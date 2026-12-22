import { addCategory } from '../helpers';
import { offeredWord, wordCounts } from '../../filing/teach';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import type { TeachFacts } from '../../filing/teach';
import { account } from './accounts';
import { mark, named } from './filedBy';

// What a person teaches on an import's review (shared/filing/teach.ts): a word with the rows under
// Other it moves, Ask me, a payee's category only where the next import would say another, all of
// it written after the rows, and taken back by Undo. Every name, amount and date is invented.

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 };
const SHEET = { kind: 'google_sheet', ref: 'ledger' };

const spent = (day: number, description: string, category = '', amount = '-12.40') => [
  `2026-10-${String(day).padStart(2, '0')}`,
  description,
  amount,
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

/** Five rows that hold "konoba" in three texts under Eating out, and two under Other. */
async function ledger(api: ContractApi, expect: Expect) {
  await account(api, expect, 'Everyday', 1000);
  const eating = await addCategory(api, expect, 'Eating out');
  const garden = await addCategory(api, expect, 'Garden');
  const other = await addCategory(api, expect, 'Other');
  await run(api, expect, [
    spent(1, 'KONOBA ZORBLATT 0042', 'Eating out'),
    spent(2, 'KONOBA ZORBLATT 0042', 'Eating out'),
    spent(3, 'KONOBA VINO', 'Eating out'),
    spent(4, 'KONOBA VINO', 'Eating out'),
    spent(5, 'KONOBA MORE PLUMBUS', 'Eating out'),
    spent(6, 'KONOBA QUIMBY', 'Other'),
    spent(7, 'KONOBA GAZORP', 'Other'),
    spent(8, 'GARDEN SQUANCH', 'Garden'),
  ]);
  return { eating, garden, other };
}

async function choices(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/remembered');
  expectOk(expect, reply, 'GET /api/remembered');
  return (reply.body as Json[])
    .filter((line) => line.section === 'choices')
    .map((line) => ({
      match: line.match,
      text: line.text,
      action: line.action,
      category_id: line.category_id,
      stopped: line.stopped,
    }));
}

async function undo(api: ContractApi, expect: Expect, body: Json) {
  const reply = await api.post('/api/remembered/teach/undo', body);
  expectOk(expect, reply, 'POST /api/remembered/teach/undo');
}

/** What a dry run of one row files it under, and by what. */
async function nextTime(api: ContractApi, expect: Expect, description: string) {
  const preview = await run(api, expect, [spent(20, description)], { dry_run: true });
  const row = preview.filing.rows[0];
  return { id: row.filed?.category.id ?? null, by: row.filed?.reason.by ?? null, ready: row.ready };
}

export const teach = [
  scenario(
    'the preview offers “Every konoba” from earlier rows, and an import teaches it after its rows',
    async (api, expect) => {
      const { eating, other } = await ledger(api, expect);
      const rows = [spent(10, 'KONOBA PLAVA 0042'), spent(11, 'KONOBA SVJEZA')];
      const preview = await run(api, expect, rows, { dry_run: true });
      const facts = preview.filing.teach as TeachFacts;
      expect(facts.payees['expense|konoba plava']).toEqual({
        words: ['konoba', 'plava'],
        mixed: false,
      });
      expect(facts.words['expense|konoba']).toEqual({
        word: 'konoba',
        direction: 'expense',
        under: { [`#${eating}`]: { rows: 5, texts: 3 } },
        catchAll: [{ id: other, name: 'Other', rows: 2 }],
        remembered: false,
      });
      expect(offeredWord(facts, 'expense|konoba plava', `#${eating}`)).toBe('konoba');
      // Under any other category the rows elsewhere rule it out.
      expect(offeredWord(facts, 'expense|konoba plava', '#999')).toBeNull();
      expect(wordCounts(facts.words['expense|konoba'], `#${eating}`)).toEqual({
        under: 5,
        texts: 3,
        elsewhere: 0,
        catchAll: 2,
      });

      const ran = await run(api, expect, rows, {
        categoryChoices: [{ id: eating }, { id: eating }],
        remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }] },
      });
      expect(ran.imported).toBe(2);
      expect(ran.taught.entries).toMatchObject([
        { match: 'word', pattern: 'konoba', category_id: eating, before: null },
      ]);
      expect(ran.taught.moved).toMatchObject({ from: ['Other'] });
      expect(ran.taught.moved.rows).toHaveLength(2);
      const moved = await named(api, expect, 'KONOBA QUIMBY');
      expect(mark(moved)).toEqual({ by: 'accepted', category: eating, current: eating });
      expect(await nextTime(api, expect, 'KONOBA BRAND NEW')).toMatchObject({
        id: eating,
        by: 'remembered',
      });

      // Undo of the moved rows puts them back under Other; Undo of the word forgets it.
      await undo(api, expect, { moved: ran.taught.moved });
      expect((await named(api, expect, 'KONOBA QUIMBY')).category_id).toBe(other);
      expect(mark(await named(api, expect, 'KONOBA GAZORP'))).toBeNull();
      expect((await choices(api, expect)).map(({ text }) => text)).toEqual(['konoba']);
      await undo(api, expect, { entries: ran.taught.entries });
      expect(await choices(api, expect)).toEqual([]);
      expect((await nextTime(api, expect, 'KONOBA BRAND NEW')).by).not.toBe('remembered');
    }
  ),

  scenario(
    'rows under Other stay there unless the switch is on, and a row moved by hand since stays',
    async (api, expect) => {
      const { eating, garden, other } = await ledger(api, expect);
      const quimby = await named(api, expect, 'KONOBA QUIMBY');
      const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA')], {
        categoryChoices: [{ id: eating }],
        remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: false }] },
      });
      expect(ran.taught.moved).toBeNull();
      expect((await named(api, expect, 'KONOBA QUIMBY')).category_id).toBe(other);
      // Try again's body, with a row moved by hand in between: only the one still under Other.
      const put = await api.put(`/api/transactions/${String(quimby.id)}`, {
        category_id: garden,
      });
      expectOk(expect, put, 'PUT /api/transactions/:id');
      const gazorp = await named(api, expect, 'KONOBA GAZORP');
      const again = await api.post('/api/remembered/teach', {
        entries: [],
        moves: [
          {
            word: 'konoba',
            to: eating,
            rows: [
              { id: quimby.id, from: other },
              { id: gazorp.id, from: other },
            ],
          },
        ],
      });
      expectOk(expect, again, 'POST /api/remembered/teach');
      expect(again.body.taught.moved.rows).toEqual([{ id: gazorp.id, from: other }]);
      expect((await named(api, expect, 'KONOBA QUIMBY')).category_id).toBe(garden);
    }
  ),

  scenario(
    'a payee’s pick is stored only where the next import would file it elsewhere',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      await run(api, expect, [
        spent(9, 'BAZAR GAZORP', 'Garden'),
        spent(9, 'BAZAR GAZORP', 'Eating out'),
      ]);
      // The same category the history gives: nothing is stored.
      const same = await run(api, expect, [spent(10, 'GARDEN SQUANCH')], {
        categoryChoices: [{ id: garden }],
      });
      expect(same.taught).toBeUndefined();
      expect(await choices(api, expect)).toEqual([]);
      // Another category than the history's: the payee goes there next time.
      const changed = await run(api, expect, [spent(11, 'GARDEN SQUANCH')], {
        categoryChoices: [{ id: eating }],
      });
      expect(changed.taught.entries).toMatchObject([
        { match: 'payee', pattern: 'garden squanch', text: 'Garden Squanch', category_id: eating },
      ]);
      expect(await nextTime(api, expect, 'GARDEN SQUANCH')).toMatchObject({
        id: eating,
        by: 'remembered',
      });
      // A payee of two categories offers Ask me, and Ask me leaves its next rows open.
      const preview = await run(api, expect, [spent(12, 'BAZAR GAZORP')], { dry_run: true });
      expect(preview.filing.teach.payees['expense|bazar gazorp'].mixed).toBe(true);
      const asked = await run(api, expect, [spent(12, 'BAZAR GAZORP')], {
        categoryChoices: [{ id: garden }],
        remember: { asks: ['expense|bazar gazorp'] },
      });
      expect(asked.taught.entries).toMatchObject([
        { match: 'payee', pattern: 'bazar gazorp', action: 'ask', category_id: null },
      ]);
      expect(await nextTime(api, expect, 'BAZAR GAZORP')).toEqual({
        id: null,
        by: null,
        ready: false,
      });
      // A pick the button made with others is the app's offer accepted: never stored.
      const pressed = await run(api, expect, [spent(13, 'GARDEN NEW PLACE')], {
        categoryChoices: [{ id: eating, accepted: true }],
      });
      expect(pressed.taught).toBeUndefined();
    }
  ),

  scenario(
    'a word taught is never stopped by its own import, and the payee it would misfile keeps its pick',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA'), spent(11, 'KONOBA RENT')], {
        categoryChoices: [{ id: eating }, { id: garden }],
        remember: {
          // The later of two for one word wins: Eating out, from Konoba Nova.
          words: [
            { word: 'konoba', payeeKey: 'expense|konoba rent', move: false },
            { word: 'konoba', payeeKey: 'expense|konoba plava', move: false },
          ],
        },
      });
      expect(
        ran.taught.entries.map((entry: Json) => [entry.match, entry.text, entry.category_id])
      ).toEqual([
        ['word', 'konoba', eating],
        ['payee', 'Konoba Rent', garden],
      ]);
      const lines = await choices(api, expect);
      expect(lines.find((line) => line.match === 'word')).toMatchObject({ stopped: null });
      expect(await nextTime(api, expect, 'KONOBA RENT')).toMatchObject({ id: garden });
      expect(await nextTime(api, expect, 'KONOBA ANOTHER')).toMatchObject({ id: eating });
    }
  ),

  scenario(
    'what the review teaches fails alone: the import stands, and Try again writes it',
    async (api, expect) => {
      if (!api.breakTeach) return;
      const { eating } = await ledger(api, expect);
      api.breakTeach(true);
      let ran: Json;
      try {
        ran = await run(api, expect, [spent(10, 'KONOBA PLAVA')], {
          categoryChoices: [{ id: eating }],
          remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }] },
        });
      } finally {
        api.breakTeach(false);
      }
      expect(ran.imported).toBe(1);
      expect(ran.taught).toBeUndefined();
      expect(ran.teach_failed.entries).toMatchObject([{ pattern: 'konoba', category_id: eating }]);
      expect((await named(api, expect, 'KONOBA PLAVA')).category_id).toBe(eating);
      expect(await choices(api, expect)).toEqual([]);
      const again = await api.post('/api/remembered/teach', ran.teach_failed);
      expectOk(expect, again, 'POST /api/remembered/teach');
      expect(again.body.taught.moved.rows).toHaveLength(2);
      expect((await choices(api, expect)).map(({ text }) => text)).toEqual(['konoba']);
    }
  ),

  scenario('two profiles: what one teaches files nothing in the other', async (api, expect) => {
    const { eating } = await ledger(api, expect);
    const other = api.other;
    await account(other, expect, 'Everyday', 500);
    const theirs = await addCategory(other, expect, 'Other');
    await run(other, expect, [spent(6, 'KONOBA QUIMBY', 'Other')]);
    const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA')], {
      categoryChoices: [{ id: eating }],
      remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }] },
    });
    expect(ran.taught.moved.rows).toHaveLength(2);
    expect((await named(other, expect, 'KONOBA QUIMBY')).category_id).toBe(theirs);
    expect((await nextTime(other, expect, 'KONOBA PLAVA')).by).toBeNull();
    // Their Undo, or their Try again with these categories, changes nothing here.
    await undo(other, expect, { entries: ran.taught.entries, moved: ran.taught.moved });
    expect((await choices(api, expect)).map(({ text }) => text)).toEqual(['konoba']);
    expect(mark(await named(api, expect, 'KONOBA GAZORP'))).toMatchObject({ by: 'accepted' });
    const foreign = await other.post('/api/remembered/teach', {
      entries: [
        {
          match: 'word',
          pattern: 'zorblatt',
          direction: 'expense',
          action: 'file',
          category_id: eating,
          text: 'zorblatt',
        },
      ],
      moves: [],
    });
    expectOk(expect, foreign, 'POST /api/remembered/teach');
    expect(foreign.body.taught.entries).toEqual([]);
    expect(await choices(other, expect)).toEqual([]);
  }),
];
