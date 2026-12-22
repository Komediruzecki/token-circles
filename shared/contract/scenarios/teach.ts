import { addCategory, listTransactions } from '../helpers';
import { offeredWord, wordCounts } from '../../filing/teach';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import type { TeachFacts } from '../../filing/teach';
import { account } from './accounts';
import { mark, named } from './filedBy';

// What a person teaches on an import's review (shared/filing/teach.ts): a word with the rows under
// Other it moves and its exceptions, Always and Ask me, nothing for a pick alone, all of it written
// after the rows, and taken back by Undo. Every name, amount and date is invented.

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
        holds: ['konoba', 'plava'],
        under: {},
        own: null,
      });
      expect(facts.words['expense|konoba']).toEqual({
        word: 'konoba',
        direction: 'expense',
        under: { [`#${eating}`]: { rows: 5, texts: 3 } },
        catchAll: [{ id: other, name: 'Other', rows: 2, payees: {} }],
        remembered: false,
      });
      expect(facts.silent).toContain(`#${other}`);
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
    'a pick alone stores nothing, on a mixed payee or a changed one, and the next import answers as before',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      await run(api, expect, [
        spent(9, 'BAZAR GAZORP', 'Garden'),
        spent(9, 'BAZAR GAZORP', 'Eating out'),
      ]);
      const ran = await run(api, expect, [spent(10, 'GARDEN SQUANCH'), spent(11, 'BAZAR GAZORP')], {
        categoryChoices: [{ id: eating }, { id: garden }],
      });
      expect(ran.imported).toBe(2);
      expect(ran.taught).toBeUndefined();
      expect(ran.teach_failed).toBeUndefined();
      expect(await choices(api, expect)).toEqual([]);
      // The rows alone say where they go: nothing remembered answers.
      expect((await nextTime(api, expect, 'GARDEN SQUANCH')).by).not.toBe('remembered');
      expect((await nextTime(api, expect, 'BAZAR GAZORP')).by).not.toBe('remembered');
      // A pick the button made with others, the same.
      const pressed = await run(api, expect, [spent(13, 'GARDEN NEW PLACE')], {
        categoryChoices: [{ id: eating, accepted: true }],
      });
      expect(pressed.taught).toBeUndefined();
    }
  ),

  scenario(
    'Always stores a payee under the category it has now, and Ask me leaves its next rows open',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      const preview = await run(api, expect, [spent(11, 'GARDEN SQUANCH')], { dry_run: true });
      expect(preview.filing.teach.payees['expense|garden squanch'].under).toEqual({
        [`#${garden}`]: 1,
      });
      const changed = await run(api, expect, [spent(11, 'GARDEN SQUANCH')], {
        categoryChoices: [{ id: eating }],
        remember: { always: ['expense|garden squanch'] },
      });
      expect(changed.taught.entries).toMatchObject([
        {
          match: 'payee',
          pattern: 'garden squanch',
          text: 'Garden Squanch',
          action: 'file',
          category_id: eating,
        },
      ]);
      expect(await nextTime(api, expect, 'GARDEN SQUANCH')).toMatchObject({
        id: eating,
        by: 'remembered',
      });
      await run(api, expect, [
        spent(9, 'BAZAR GAZORP', 'Garden'),
        spent(9, 'BAZAR GAZORP', 'Eating out'),
      ]);
      const mixed = await run(api, expect, [spent(12, 'BAZAR GAZORP')], { dry_run: true });
      expect(mixed.filing.teach.payees['expense|bazar gazorp'].under).toEqual({
        [`#${garden}`]: 1,
        [`#${eating}`]: 1,
      });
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
    }
  ),

  scenario(
    'a word’s exceptions: a pick, the app’s own filing and a payee taken back, and none for the rest',
    async (api, expect) => {
      const { eating, garden, other } = await ledger(api, expect);
      await run(api, expect, [
        spent(7, 'KONOBA SQUANCH', 'Garden'),
        spent(8, 'KONOBA SQUANCH', 'Garden'),
        spent(9, 'KONOBA SQUANCH', 'Garden'),
        spent(9, 'KONOBA SKALA', 'Other'),
      ]);
      const asked = await api.post('/api/remembered', {
        match: 'payee',
        text: 'KONOBA QUIMBY',
        direction: 'expense',
        action: 'ask',
      });
      expectOk(expect, asked, 'POST /api/remembered');
      const rows = [
        spent(10, 'KONOBA PLAVA'),
        spent(10, 'KONOBA RENT'),
        spent(10, 'KONOBA SQUANCH'),
        spent(10, 'KONOBA ZEPHYR'),
        spent(10, 'KONOBA OPEN'),
        spent(10, 'KONOBA MIX'),
        spent(11, 'KONOBA MIX'),
        spent(10, 'KONOBA QUIMBY'),
        spent(10, 'KONOBA GAZORP'),
        spent(10, 'KONOBA SHELF'),
      ];
      const preview = await run(api, expect, rows, { dry_run: true });
      // The app files Konoba Squanch under Garden by itself, and leaves Zephyr and Open to the person.
      const filed = (at: number) => preview.filing.rows[at].filed?.category.id ?? null;
      expect([filed(2), filed(3), filed(4)]).toEqual([garden, null, null]);
      const ran = await run(api, expect, rows, {
        categoryChoices: [
          { id: eating },
          { id: garden },
          null,
          null,
          null,
          { id: garden },
          { id: eating },
          { id: garden },
          { id: garden },
          { id: other },
        ],
        remember: {
          words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }],
          takenBack: ['expense|konoba zephyr', 'expense|konoba shelf'],
        },
      });
      expect(
        ran.taught.entries.map((entry: Json) => [
          entry.match,
          entry.text,
          entry.action,
          entry.category_id,
        ])
      ).toEqual([
        ['word', 'konoba', 'file', eating],
        ['payee', 'Konoba Rent', 'file', garden],
        ['payee', 'Konoba Squanch', 'file', garden],
        ['payee', 'Konoba Zephyr', 'ask', null],
        ['payee', 'Konoba Gazorp', 'file', garden],
        ['payee', 'Konoba Shelf', 'ask', null],
      ]);
      // Konoba Quimby is remembered itself and Konoba Gazorp is an exception: their rows under
      // Other stay there. Konoba Skala's moves.
      expect(ran.taught.moved.rows).toEqual([
        { id: (await named(api, expect, 'KONOBA SKALA')).id, from: other },
      ]);
      const gazorp = (await listTransactions(api, expect)).filter(
        (row) => row.description === 'KONOBA GAZORP'
      );
      expect(gazorp.map((row) => row.category_id).sort()).toEqual([other, garden].sort());
      expect(await nextTime(api, expect, 'KONOBA RENT')).toMatchObject({ id: garden });
      expect(await nextTime(api, expect, 'KONOBA SQUANCH')).toMatchObject({ id: garden });
      expect(await nextTime(api, expect, 'KONOBA ZEPHYR')).toMatchObject({ id: null, by: null });
      expect(await nextTime(api, expect, 'KONOBA QUIMBY')).toMatchObject({ id: null, by: null });
      expect(await nextTime(api, expect, 'KONOBA OPEN')).toMatchObject({
        id: eating,
        by: 'remembered',
      });
      expect(await nextTime(api, expect, 'KONOBA BRAND NEW')).toMatchObject({ id: eating });
    }
  ),

  scenario(
    'a payee whose rows go to two categories teaches no word and no Always',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA'), spent(11, 'KONOBA PLAVA')], {
        categoryChoices: [{ id: garden }, { id: eating }],
        remember: {
          words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }],
          always: ['expense|konoba plava'],
        },
      });
      expect(ran.imported).toBe(2);
      expect(ran.taught).toBeUndefined();
      expect(await choices(api, expect)).toEqual([]);
    }
  ),

  scenario(
    'a word with 600 exceptions stores them all, and Undo takes them all back',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      const letter = (at: number) => String.fromCharCode(65 + at);
      const rest = Array.from({ length: 600 }, (_, at) =>
        spent(10, `KONOBA ZORB${letter(Math.floor(at / 26))}${letter(at % 26)}`)
      );
      const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA'), ...rest], {
        categoryChoices: [{ id: eating }, ...rest.map(() => ({ id: garden }))],
        remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: false }] },
      });
      const entries = ran.taught.entries as Json[];
      expect(entries).toHaveLength(601);
      expect(new Set(entries.map((entry) => entry.id)).size).toBe(601);
      const stored = await choices(api, expect);
      expect(stored).toHaveLength(601);
      expect(stored.filter((line) => line.category_id === garden)).toHaveLength(600);
      await undo(api, expect, { entries });
      expect(await choices(api, expect)).toEqual([]);
    }
  ),

  scenario(
    'an Ask me payee is left alone by a taught word, in the preview and in Move',
    async (api, expect) => {
      const { eating, other } = await ledger(api, expect);
      const asked = await api.post('/api/remembered', {
        match: 'payee',
        text: 'KONOBA QUIMBY',
        direction: 'expense',
        action: 'ask',
      });
      expectOk(expect, asked, 'POST /api/remembered');
      const rows = [spent(10, 'KONOBA PLAVA'), spent(10, 'KONOBA QUIMBY')];
      const preview = await run(api, expect, rows, { dry_run: true });
      const facts = preview.filing.teach as TeachFacts;
      expect(facts.payees['expense|konoba quimby']!.own).toBe('ask');
      expect(facts.payees['expense|konoba quimby']!.holds).toContain('konoba');
      // Its row under Other is that payee's: Move counts Konoba Gazorp's alone.
      expect(facts.words['expense|konoba']!.catchAll).toEqual([
        { id: other, name: 'Other', rows: 1, payees: {} },
      ]);
      expect(preview.filing.rows[1].filed).toBeNull();
      const ran = await run(api, expect, rows, {
        categoryChoices: [{ id: eating }, null],
        remember: { words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: true }] },
      });
      expect(ran.taught.entries.map((entry: Json) => entry.match)).toEqual(['word']);
      expect(ran.taught.moved.rows).toEqual([
        { id: (await named(api, expect, 'KONOBA GAZORP')).id, from: other },
      ]);
      const quimby = (await listTransactions(api, expect)).filter(
        (row) => row.description === 'KONOBA QUIMBY'
      );
      expect(quimby.map((row) => row.category_id ?? null).sort()).toEqual([other, null].sort());
      expect(await nextTime(api, expect, 'KONOBA QUIMBY')).toMatchObject({ id: null, by: null });
    }
  ),

  scenario(
    'Undo takes back only what the import wrote, and a word stopped since all the same',
    async (api, expect) => {
      const { eating, garden } = await ledger(api, expect);
      // Remembered before as Ask me: the import changes it, and Undo would put that back.
      const asked = await api.post('/api/remembered', {
        match: 'payee',
        text: 'GARDEN SQUANCH',
        direction: 'expense',
        action: 'ask',
      });
      expectOk(expect, asked, 'POST /api/remembered');
      const ran = await run(api, expect, [spent(10, 'KONOBA PLAVA'), spent(11, 'GARDEN SQUANCH')], {
        categoryChoices: [{ id: eating }, { id: eating }],
        remember: {
          words: [{ word: 'konoba', payeeKey: 'expense|konoba plava', move: false }],
          always: ['expense|garden squanch'],
        },
      });
      const [word, payee] = ran.taught.entries as Json[];
      const edit = async (id: number, body: Json) =>
        expectOk(
          expect,
          await api.patch(`/api/remembered/${id}`, body),
          'PATCH /api/remembered/:id'
        );
      expect(payee!.before).toMatchObject({ action: 'ask' });
      await edit(word!.id, { category_id: garden });
      await edit(payee!.id, { category_id: garden });
      await undo(api, expect, { entries: ran.taught.entries });
      const byMatch = (a: Json, b: Json) => (a.match < b.match ? 1 : -1);
      expect((await choices(api, expect)).sort(byMatch)).toEqual([
        { match: 'word', text: 'konoba', action: 'file', category_id: garden, stopped: null },
        {
          match: 'payee',
          text: 'Garden Squanch',
          action: 'file',
          category_id: garden,
          stopped: null,
        },
      ]);

      // A word stopped since by a row filed elsewhere is no change of the person's to it.
      const vino = await run(api, expect, [spent(12, 'VINO ZORB')], {
        categoryChoices: [{ id: eating }],
        remember: { words: [{ word: 'zorb', payeeKey: 'expense|vino zorb', move: false }] },
      });
      const row = await named(api, expect, 'VINO ZORB');
      expectOk(
        expect,
        await api.put(`/api/transactions/${String(row.id)}`, { category_id: garden }),
        'PUT /api/transactions/:id'
      );
      const zorb = (await choices(api, expect)).find((line) => line.text === 'zorb');
      expect(zorb?.stopped ?? null).not.toBeNull();
      await undo(api, expect, { entries: vino.taught.entries });
      expect((await choices(api, expect)).map((line) => line.text)).not.toContain('zorb');
    }
  ),

  scenario('a payee whose key is 600 characters long is remembered', async (api, expect) => {
    const { eating } = await ledger(api, expect);
    // A text with no word in it is its own payee, all of it.
    const description = '4 '.repeat(300).trim();
    const preview = await run(api, expect, [spent(10, description)], { dry_run: true });
    const key = preview.filing.rows[0].payeeKey as string;
    expect(key.length).toBeGreaterThan(600);
    const ran = await run(api, expect, [spent(10, description)], {
      categoryChoices: [{ id: eating }],
      remember: { asks: [key] },
    });
    expect(ran.taught.entries).toMatchObject([{ match: 'payee', action: 'ask' }]);
    expect(ran.taught.entries[0].pattern).toHaveLength(key.length - 'expense|'.length);
    expect(await nextTime(api, expect, description)).toMatchObject({ id: null, by: null });
  }),

  scenario(
    'a word taught is never stopped by its own import, and the payee it would misfile is its exception',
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
