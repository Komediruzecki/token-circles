import { IMPORT_CHOICES_MESSAGES as M } from '../../importChoices.messages';
import { IMPORT_SOURCE_MESSAGES as SOURCE } from '../../importSourceSchema.messages';
import { addTransaction } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { restoredAsIs } from './backup';
import { sourceForm } from './importSources';

/** The sheet Connected Sources saves in these scenarios (importSources.ts), its first tab. */
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/contract-sheet/edit#gid=0';
/** Another tab of the same sheet. */
const OTHER_TAB_URL = 'https://docs.google.com/spreadsheets/d/contract-sheet/edit#gid=1234';

/** Every field Map columns names, the ones this sheet has by their headers, the rest left out. */
const MAPPING = {
  date: 'Date',
  description: 'Description',
  amount: 'Amount',
  category: 'Category',
  currency: '',
  beneficiary: '',
  payor: '',
  means_of_payment: '',
  exchange_rate: '',
  notes: '',
  type: '',
  amount_local: '',
};

/**
 * What the Import page sends after an import of the sheet (features/import/importFlow.ts): the
 * columns, every value's type with the one the person picked, the account Savings it may make,
 * the tracking start date, and both records of each move kept on the preview.
 */
export function choicesForm(fields: Record<string, unknown> = {}) {
  return {
    url: SHEET_URL,
    mapping: MAPPING,
    category_types: { Groceries: 'expense', Salary: 'income', Savings: 'account' },
    picked_types: ['Savings'],
    account_types: { Savings: 'savings' },
    account_balances: { Savings: '250.00' },
    account_balance_dates: { Savings: '2026-01-31' },
    start_date: '2026-01-01',
    handling: { mirroredMoves: 'keep-both' },
    ...fields,
  };
}

/** The choices as both runtimes answer them for that body, with no mark to check them. */
const { url: _url, ...FORM } = choicesForm();
const REMEMBERED = { sheet_id: 'contract-sheet', tab: '0', ...FORM, check_reason: null };
/** The same choices kept for the other tab. */
const OTHER_TAB_REMEMBERED = { ...REMEMBERED, tab: '1234' };

/** Nothing chosen, as a sheet's choices start. */
const NOTHING = {
  mapping: {},
  category_types: {},
  picked_types: [],
  account_types: {},
  account_balances: {},
  account_balance_dates: {},
  start_date: '',
  handling: {},
};

/** A rule set with one keyword rule, as the rules editor saves it (imports.ts). */
export const RULES = {
  version: 1,
  mode: 'extend',
  baseGroup: 'croatian',
  categoryRules: [{ category: 'Company', keywords: ['acme saas'] }],
  transferRules: { ownAccounts: ['Everyday'], keywords: ['top-up'], counterparts: {} },
};

/** The choices kept for the sheet a link names, or null for a sheet with none. */
async function choicesOf(api: ContractApi, expect: Expect, url = SHEET_URL): Promise<Json | null> {
  const reply = await api.get(`/api/import-choices?url=${encodeURIComponent(url)}`);
  expectOk(expect, reply, 'GET /api/import-choices');
  return reply.body.choices as Json | null;
}

/** The saved sheets as Connected Sources lists them, each with its sheet's mark. */
async function sourcesOf(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/import-sources');
  expectOk(expect, reply, 'GET /api/import-sources');
  return reply.body as Json[];
}

/** What a profile keeps for imports, as each runtime stores it. */
async function keptFor(who: ContractApi) {
  const held = await who.stored(who.profile);
  return {
    choices: held['import choices'],
    rules: held['import rules'],
    sources: held['import sources'],
  };
}

/** A profile's import rules, its choices for the sheet and the sheet saved. */
async function setUpImports(who: ContractApi, expect: Expect): Promise<number> {
  expectOk(expect, await who.put('/api/import-rules', RULES), 'PUT /api/import-rules');
  expectOk(expect, await who.put('/api/import-choices', choicesForm()), 'PUT /api/import-choices');
  return added(who, expect, '/api/import-sources', sourceForm());
}

export const importChoices = [
  scenario(
    "an import's choices are kept by its sheet's tab, read back by any link to it, and changed by the next import",
    async (api, expect) => {
      expect(await choicesOf(api, expect)).toBeNull();

      const saved = await api.put('/api/import-choices', choicesForm());
      expectOk(expect, saved, 'PUT /api/import-choices');
      expect(saved.body).toEqual({ choices: REMEMBERED });
      expect(await choicesOf(api, expect)).toEqual(REMEMBERED);
      // A link that names no tab is the first one, gid 0. Another tab is another sheet's choices.
      expect(
        await choicesOf(api, expect, 'https://docs.google.com/spreadsheets/d/contract-sheet/edit')
      ).toEqual(REMEMBERED);
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toBeNull();
      // Each profile keeps its own.
      expect(await choicesOf(api.other, expect)).toBeNull();

      // The next import types Savings as an expense, picks Groceries too and clears the start
      // date. What it sends replaces what was kept; what it leaves out stays.
      const changed = await api.put('/api/import-choices', {
        url: SHEET_URL,
        category_types: { Groceries: 'expense', Salary: 'income', Savings: 'expense' },
        picked_types: ['Savings', 'Groceries'],
        start_date: '',
      });
      expectOk(expect, changed, 'PUT /api/import-choices, the change');
      const after = {
        ...REMEMBERED,
        category_types: { Groceries: 'expense', Salary: 'income', Savings: 'expense' },
        picked_types: ['Savings', 'Groceries'],
        start_date: '',
      };
      expect(changed.body).toEqual({ choices: after });
      expect(await choicesOf(api, expect)).toEqual(after);
    }
  ),

  scenario(
    'a body is refused at the field it gets wrong, and an entry that does not read is left out',
    async (api, expect) => {
      const noLink = await api.put('/api/import-choices', { mapping: MAPPING });
      expect(noLink.status).toBe(400);
      expect(noLink.body).toEqual({ error: SOURCE.url, fields: { url: SOURCE.url } });
      const asked = await api.get('/api/import-choices');
      expect(asked.status).toBe(400);
      expect(asked.body).toEqual({ error: SOURCE.url, fields: { url: SOURCE.url } });
      const published = await api.get(
        `/api/import-choices?url=${encodeURIComponent('https://docs.google.com/spreadsheets/d/e/2PACX-example/pubhtml')}`
      );
      expect(published.status).toBe(400);
      expect(published.body).toEqual({
        error: SOURCE.published,
        fields: { url: SOURCE.published },
      });

      const shapes = await api.put('/api/import-choices', {
        url: SHEET_URL,
        mapping: 'Date',
        picked_types: 'Savings',
        start_date: '31/01/2026',
        handling: 'keep-both',
      });
      expect(shapes.status).toBe(400);
      expect(shapes.body.fields).toEqual({
        mapping: M.mapping,
        picked_types: M.picked_types,
        start_date: M.start_date,
        handling: M.handling,
      });
      expect(await choicesOf(api, expect)).toBeNull();
      // Only a delete marks a sheet to check: a body can clear the mark, and set none.
      for (const reason of ['deleted', 'removed', true, 'odd']) {
        const marked = await api.put('/api/import-choices', {
          url: SHEET_URL,
          check_reason: reason,
        });
        expect(marked.status).toBe(400);
        expect(marked.body.fields).toEqual({ check_reason: M.check_reason });
      }
      expect(await choicesOf(api, expect)).toBeNull();

      // A field Map columns does not have, a type the import does not know, a date it cannot read
      // and a handling choice it does not offer are left out; the rest is kept.
      const odd = await api.put('/api/import-choices', {
        url: SHEET_URL,
        mapping: { date: 'Date', colour: 'Hue' },
        category_types: { Groceries: 'expense', Garden: 'sideways' },
        picked_types: ['Garden', 7, ''],
        account_types: { Savings: 'vault', Jar: 'cash' },
        account_balances: { Savings: 46.25, Jar: '' },
        account_balance_dates: { Savings: '31/01/2026', Jar: '2026-02-28' },
        handling: { mirroredMoves: 'both' },
      });
      expectOk(expect, odd, 'PUT /api/import-choices, odd entries');
      expect(odd.body.choices).toEqual({
        sheet_id: 'contract-sheet',
        tab: '0',
        ...NOTHING,
        mapping: { date: 'Date' },
        category_types: { Groceries: 'expense' },
        picked_types: ['Garden'],
        account_types: { Jar: 'cash' },
        account_balances: { Savings: '46.25' },
        account_balance_dates: { Jar: '2026-02-28' },
        check_reason: null,
      });
    }
  ),

  scenario(
    'Delete all and Clear Profile Data mark every remembered sheet to check, removing a saved sheet marks its tab only, and an import clears the mark',
    async (api, expect) => {
      const source = await setUpImports(api, expect);
      const otherTab = choicesForm({ url: OTHER_TAB_URL });
      expectOk(expect, await api.put('/api/import-choices', otherTab), 'PUT the other tab');
      expectOk(expect, await api.other.put('/api/import-choices', choicesForm()), "PUT another's");
      await addTransaction(api, expect, { description: 'Lunch', amount: 12.5 });
      expect(await sourcesOf(api, expect)).toEqual([
        expect.objectContaining({ id: source, check_reason: null }),
      ]);

      // Delete all: every sheet the profile remembers, its choices kept. Not another profile's.
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      const deleted = { ...REMEMBERED, check_reason: 'deleted' };
      expect(await choicesOf(api, expect)).toEqual(deleted);
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toEqual({
        ...OTHER_TAB_REMEMBERED,
        check_reason: 'deleted',
      });
      expect(await choicesOf(api.other, expect)).toEqual(REMEMBERED);
      // The saved sheet says so at its row.
      expect(await sourcesOf(api, expect)).toEqual([
        expect.objectContaining({ id: source, check_reason: 'deleted' }),
      ]);

      // New columns for the saved sheet are choices, and no import: the mark stays.
      expectOk(
        expect,
        await api.put(`/api/import-sources/${source}`, { category_types: { Savings: 'account' } }),
        'PUT the types'
      );
      expect(await choicesOf(api, expect)).toMatchObject({ check_reason: 'deleted' });
      // An import keeps the choices it ran with and clears the mark, of its own tab only.
      const imported = await api.put('/api/import-choices', {
        ...choicesForm(),
        check_reason: null,
      });
      expectOk(expect, imported, 'PUT the choices of the import');
      expect(imported.body).toEqual({ choices: REMEMBERED });
      expect(await choicesOf(api, expect)).toEqual(REMEMBERED);
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toMatchObject({
        check_reason: 'deleted',
      });
      expect(await sourcesOf(api, expect)).toEqual([
        expect.objectContaining({ id: source, check_reason: null }),
      ]);
      expectOk(
        expect,
        await api.put('/api/import-choices', { url: OTHER_TAB_URL, check_reason: null }),
        'PUT the choices of the other import'
      );
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toEqual(OTHER_TAB_REMEMBERED);

      // Removing the saved sheet keeps the rows and the choices, and marks that tab only.
      expectOk(
        expect,
        await api.delete(`/api/import-sources/${source}`),
        'DELETE /api/import-sources/:id'
      );
      expect(await choicesOf(api, expect)).toEqual({ ...REMEMBERED, check_reason: 'removed' });
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toEqual(OTHER_TAB_REMEMBERED);
      // Added again, it says so at its row from the start.
      const again = await added(api, expect, '/api/import-sources', sourceForm());
      expect(await sourcesOf(api, expect)).toEqual([
        expect.objectContaining({ id: again, check_reason: 'removed' }),
      ]);

      // Clear Profile Data: every remembered sheet again, the choices kept.
      expectOk(expect, await api.delete('/api/profile/data'), 'DELETE /api/profile/data');
      expect(await choicesOf(api, expect)).toEqual(deleted);
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toEqual({
        ...OTHER_TAB_REMEMBERED,
        check_reason: 'deleted',
      });
      expect(await choicesOf(api.other, expect)).toEqual(REMEMBERED);
    }
  ),

  scenario(
    'Clear Profile Data keeps the import rules and the choices and deletes the saved sheets; Delete Profile deletes all three',
    async (api, expect) => {
      await setUpImports(api, expect);
      expect(await keptFor(api)).toEqual({ choices: 1, rules: 1, sources: 1 });
      expectOk(expect, await api.delete('/api/profile/data'), 'DELETE /api/profile/data');
      expect(await keptFor(api)).toEqual({ choices: 1, rules: 1, sources: 0 });
      const rules = await api.get('/api/import-rules');
      expectOk(expect, rules, 'GET /api/import-rules');
      expect(rules.body).toMatchObject({
        hasStoredRules: true,
        categoryRules: [{ category: 'Company', keywords: ['acme saas'] }],
      });
      expect((await api.get('/api/import-sources')).body).toEqual([]);

      const made = await api.post('/api/profiles', { name: 'Spare' });
      expectOk(expect, made, 'POST /api/profiles');
      const spare = api.as(made.body.id as number);
      await setUpImports(spare, expect);
      expect(await keptFor(spare)).toEqual({ choices: 1, rules: 1, sources: 1 });
      expectOk(
        expect,
        await api.delete(`/api/profiles/${spare.profile}`),
        'DELETE /api/profiles/:id'
      );
      expect(await keptFor(spare)).toEqual({ choices: 0, rules: 0, sources: 0 });
      expect(await keptFor(api)).toEqual({ choices: 1, rules: 1, sources: 0 });
    }
  ),

  scenario(
    "a saved sheet's new columns or types are its choices, and its sync time or schedule changes none",
    async (api, expect) => {
      expectOk(expect, await api.put('/api/import-choices', choicesForm()), 'PUT the choices');
      const id = await added(api, expect, '/api/import-sources', sourceForm());
      expect(await choicesOf(api, expect)).toEqual(REMEMBERED);

      // What Connected Sources changes after a Sync, and the schedule: no choice of the sheet's.
      expectOk(
        expect,
        await api.put(`/api/import-sources/${id}`, {
          last_synced_at: '2026-10-08T09:30:00.000Z',
          schedule: 'manual',
          label: 'Joint ledger',
        }),
        'PUT the sync time'
      );
      expect(await choicesOf(api, expect)).toEqual(REMEMBERED);

      // New columns and types: Sync and the daily sync read the memory first, so it takes them. A
      // field the saved mapping leaves out is one Sync leaves unmapped; every other choice stays.
      expectOk(
        expect,
        await api.put(`/api/import-sources/${id}`, {
          mapping: { date: 'Date', amount: 'Amount' },
          category_types: { Savings: 'expense' },
        }),
        'PUT the columns and types'
      );
      const unmapped = Object.fromEntries(Object.keys(MAPPING).map((field) => [field, '']));
      expect(await choicesOf(api, expect)).toEqual({
        ...REMEMBERED,
        mapping: { ...unmapped, date: 'Date', amount: 'Amount' },
        category_types: { Savings: 'expense' },
      });

      // No saved mapping at all is one Sync detects, and so does the memory.
      expectOk(
        expect,
        await api.put(`/api/import-sources/${id}`, { mapping: null }),
        'PUT no mapping'
      );
      expect(await choicesOf(api, expect)).toMatchObject({
        mapping: {},
        category_types: { Savings: 'expense' },
        picked_types: ['Savings'],
      });

      // A saved sheet no import has brought in starts a memory with them.
      const other = await added(
        api,
        expect,
        '/api/import-sources',
        sourceForm({ config: { url: OTHER_TAB_URL, sheetName: '' } })
      );
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toBeNull();
      expectOk(
        expect,
        await api.put(`/api/import-sources/${other}`, { category_types: { Salary: 'income' } }),
        "PUT the other tab's types"
      );
      expect(await choicesOf(api, expect, OTHER_TAB_URL)).toEqual({
        ...NOTHING,
        sheet_id: 'contract-sheet',
        tab: '1234',
        category_types: { Salary: 'income' },
        check_reason: null,
      });
    }
  ),

  scenario(
    "a backup carries each tab's choices and their mark out and back in",
    async (api, expect) => {
      expectOk(expect, await api.put('/api/import-choices', choicesForm()), 'PUT the first tab');
      // The first tab marked to check, as Delete all leaves it; the second imported since.
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      const second = choicesForm({ url: OTHER_TAB_URL, picked_types: [], start_date: '' });
      expectOk(expect, await api.put('/api/import-choices', second), 'PUT the second tab');
      const first = { ...REMEMBERED, check_reason: 'deleted' };

      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const { url: _second, ...secondForm } = second;
      const secondKept = {
        sheet_id: 'contract-sheet',
        tab: '1234',
        ...secondForm,
        check_reason: null,
      };
      expect(taken.body.importChoices).toHaveLength(2);
      for (const kept of [first, secondKept]) {
        expect(taken.body.importChoices).toContainEqual(
          expect.objectContaining({ profile_id: api.profile, ...kept })
        );
      }

      const back = await restoredAsIs(api, expect);
      expect(back.profile).not.toBe(api.profile);
      expect(await choicesOf(back, expect)).toEqual(first);
      expect(await choicesOf(back, expect, OTHER_TAB_URL)).toEqual(secondKept);
    }
  ),
];
