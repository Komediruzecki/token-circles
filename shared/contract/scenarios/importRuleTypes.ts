import { autoDetectMapping } from '../../importMapping';
import { processFiles } from '../../bankImport/process';
import { checkBankImportRulesSpec, resolveEffectiveRules } from '../../bankImport/rulesSpec';
import { addCategory, listTransactions, rowsOf, transactionForm } from '../helpers';
import { added, expectOk, scenario } from '../types';
import { mark, named } from './filedBy';
import type { CategoryRuleSet } from '../../bankImport/types';
import type { ContractApi, Expect, Json } from '../types';

// A bank statement's rows run through the keyword rules, as the Bank imports tab runs them
// (features/import/importFlow.ts): with the space's categories and their types. The Salary keyword
// 'plaća' matched inside 'PLAĆANJE', the start of every PBZ card payment, so a card payment with
// no keyword of its own went in as an expense under Salary, and the import made an expense twin of
// the income Salary for it (shared/importCategories.ts). Every name, amount and date is invented.

const ERSTE_META =
  'Izvod prometa po racunu HR0000000000000000000 za period od 01.11.2026. do 30.11.2026. Valuta EUR';
const ERSTE_HEADER =
  'Redni broj;Datum valute;Datum izvrsenja;Opis placanja;Broj racuna;Isplate;Uplate;Stanje;PNB pl;PNB pr;Platitelj/Primatelj;Mjesto;Referenca';

/** Description, debit, credit: an Erste line of a made-up statement. */
type Line = [description: string, debit: string, credit: string];

const LINES: Line[] = [
  ['POS PLAĆANJE TEST SHOP 0000', '12,50', ''],
  ['ISPLATA PLAĆE TEST EMPLOYER', '', '1.500,00'],
  // A refund: money in from a merchant with a keyword keeps the merchant's category.
  ['POVRAT KONZUM TEST 0000', '', '4,20'],
];

/** Erste exports in windows-1250; the one letter outside ASCII here is 'Ć' (0xC6). */
function windows1250(text: string): Uint8Array {
  return Uint8Array.from([...text].map((ch) => (ch === 'Ć' ? 0xc6 : ch.charCodeAt(0))));
}

function statement(lines: Line[]): Uint8Array {
  const rows = lines.map(
    ([description, debit, credit], i) =>
      `${i + 1};0${i + 3}.11.2026;0${i + 3}.11.2026;${description};HR00;${debit};${credit};0,00;;;TEST;ZAGREB;${i}`
  );
  return windows1250([ERSTE_META, ERSTE_HEADER, ...rows].join('\n'));
}

/** The Salary rule as the built-in Croatian rules had it up to 6.0.0, as saved rule sets hold it. */
const OLD_SALARY_RULE = {
  category: 'Salary',
  formerly: ['Salary Eur'],
  keywords: [
    'isplata plaće',
    'isplata place',
    'isplata potpore',
    'neto plaća',
    'neto placa',
    'naknada za prijevoz',
    'naknada za bolovanje',
    'plaća',
    'salary',
    'payroll',
  ],
};

/** A new profile: it starts with the default categories, the income Salary among them. */
async function household(api: ContractApi, expect: Expect): Promise<ContractApi> {
  const made = await api.post('/api/profiles', { name: 'Household' });
  expectOk(expect, made, 'POST /api/profiles');
  return api.as(made.body.id as number);
}

/** Read the statement with `categoryRules`, the space's categories given, and import it. */
async function importStatement(
  api: ContractApi,
  expect: Expect,
  categoryRules?: CategoryRuleSet
): Promise<Json[]> {
  const categories = (await rowsOf(api, expect, '/api/categories')) as Array<{
    name: string;
    type: string;
  }>;
  const read = await processFiles(
    [{ filename: 'Izvadak.csv', bytes: statement(LINES), targetAccount: 'Giro' }],
    { categoryRules, categoryNames: categories.map((c) => c.name), categories }
  );
  expect(read.perFile[0]?.bankId).toBe('erste');
  const ran = await api.post('/api/import/execute', {
    rows: read.rows,
    mapping: autoDetectMapping(read.headers),
    defaultCurrency: 'EUR',
    approvedCategories: ['Other'],
  });
  expectOk(expect, ran, 'POST /api/import/execute');
  expect(ran.body).toMatchObject({ imported: LINES.length });
  return rowsOf(api, expect, '/api/categories');
}

/** Each imported row by description: its type and its category's name and type. */
async function filed(api: ContractApi, expect: Expect, categories: Json[]) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const rows = await listTransactions(api, expect);
  return Object.fromEntries(
    rows.map((row) => {
      const category = byId.get(row.category_id);
      return [row.description, [row.type, category?.name, category?.type]];
    })
  );
}

const EXPECTED = {
  'POS PLAĆANJE TEST SHOP 0000': ['expense', 'Other', 'expense'],
  'ISPLATA PLAĆE TEST EMPLOYER': ['income', 'Salary', 'income'],
  'POVRAT KONZUM TEST 0000': ['income', 'Groceries', 'expense'],
};

export const importRuleTypes = [
  scenario(
    'a card payment the rules know nothing of is an expense under the fallback, never Salary',
    async (api, expect) => {
      const house = await household(api, expect);
      const categories = await importStatement(house, expect);
      expect(await filed(house, expect, categories)).toEqual(EXPECTED);
      // No spending twin of the income Salary.
      expect(categories.filter((c) => c.name === 'Salary').map((c) => c.type)).toEqual(['income']);
    }
  ),

  scenario(
    "a saved rule set with the old plain 'plaća' keeps card payments out of Salary too",
    async (api, expect) => {
      const house = await household(api, expect);
      // A full copy, as the rules editor and a rules file save one, holding the old Salary rule
      // and a grocery rule.
      const saved = await house.put('/api/import-rules', {
        version: 1,
        mode: 'replace',
        baseGroup: 'croatian',
        categoryRules: [OLD_SALARY_RULE, { category: 'Groceries', keywords: ['konzum'] }],
        transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
      });
      expectOk(expect, saved, 'PUT /api/import-rules');
      const stored = await house.get('/api/import-rules');
      expectOk(expect, stored, 'GET /api/import-rules');
      // The file is kept as it was sent: the plain keyword stays plain.
      expect(stored.body.categoryRules[0].keywords).toEqual(OLD_SALARY_RULE.keywords);
      const spec = checkBankImportRulesSpec(stored.body);
      expect(spec.ok).toBe(true);
      if (!spec.ok) return;

      const categories = await importStatement(
        house,
        expect,
        resolveEffectiveRules(spec.value).categoryRules
      );
      expect(await filed(house, expect, categories)).toEqual(EXPECTED);
      expect(categories.filter((c) => c.name === 'Salary').map((c) => c.type)).toEqual(['income']);
    }
  ),

  scenario(
    'an expense row whose sheet gives it an income category keeps that name, not the fallback',
    async (api, expect) => {
      // The guard limits only what a built-in keyword guesses (shared/bankImport/classify.ts). A
      // category the sheet gives is the person's, and no keyword rule reads it: the row keeps
      // Salary. Which Salary it files under is shared/importCategories.ts's rule: nothing was
      // ever spent under the income one, so an expense category is made beside it.
      const house = await household(api, expect);
      const ran = await house.post('/api/import/execute', {
        rows: [['2026-11-05', 'Company payout test', '-200', 'Salary', 'Expense']],
        mapping: { date: 0, description: 1, amount: 2, category: 3, type: 4 },
        defaultCurrency: 'EUR',
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 1 });
      const categories = await rowsOf(house, expect, '/api/categories');
      expect(await filed(house, expect, categories)).toEqual({
        'Company payout test': ['expense', 'Salary', 'expense'],
      });
    }
  ),

  scenario(
    'an expense row goes under an income category that already has expenses, with no twin made',
    async (api, expect) => {
      // Reimbursed costs kept under the income category that pays them back, on purpose.
      const house = await household(api, expect);
      const categories = await rowsOf(house, expect, '/api/categories');
      const salary = categories.find((c) => c.name === 'Salary')!;
      expect(salary.type).toBe('income');
      await added(
        house,
        expect,
        '/api/transactions',
        transactionForm({ description: 'Desk for the office', category_id: salary.id })
      );
      const ran = await house.post('/api/import/execute', {
        rows: [
          ['2026-11-05', 'Company payout test', '-200', ' salary ', 'Expense'],
          ['2026-11-06', 'Present test', '-20', 'Gifts', 'Expense'],
        ],
        mapping: { date: 0, description: 1, amount: 2, category: 3, type: 4 },
        defaultCurrency: 'EUR',
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      expect(ran.body).toMatchObject({ imported: 2, created_categories: ['Gifts'], issues: [] });
      const row = await named(house, expect, 'Company payout test');
      expect(row).toMatchObject({ type: 'expense', category_id: salary.id });
      expect(mark(row)).toBeNull();
      const after = await rowsOf(house, expect, '/api/categories');
      expect(after.filter((c) => c.name === 'Salary').map((c) => c.type)).toEqual(['income']);
      // Nothing was spent under the income Gifts, so its twin is made as before.
      expect((await named(house, expect, 'Present test')).category_id).toBe(
        after.find((c) => c.name === 'Gifts' && c.type === 'expense')!.id
      );
    }
  ),

  scenario(
    'a word the person added may put an expense under an income category, a built-in one never',
    async (api, expect) => {
      const house = await household(api, expect);
      const own = await addCategory(house, expect, 'Company money', 'income');
      await added(
        house,
        expect,
        '/api/transactions',
        transactionForm({ description: 'Desk for the office', category_id: own })
      );
      // One word of the person's own in the built-in Salary list, which is saved whole, and one
      // for a category of theirs.
      const saved = {
        version: 1,
        mode: 'replace',
        baseGroup: 'croatian',
        categoryRules: [
          { ...OLD_SALARY_RULE, keywords: [...OLD_SALARY_RULE.keywords, 'zorblatt'] },
          { category: 'Company money', keywords: ['quimby'] },
        ],
        transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
      };
      expectOk(expect, await house.put('/api/import-rules', saved), 'PUT /api/import-rules');
      const categories = (await rowsOf(house, expect, '/api/categories')) as Array<{
        name: string;
        type: string;
      }>;
      const lines: Line[] = [
        ['POS PLAĆANJE TEST SHOP 0000', '12,50', ''],
        ['PAYROLL TEST CORRECTION', '30,00', ''],
        ['ZORBLATT TEST 0000', '9,00', ''],
        ['QUIMBY TEST 0000', '7,00', ''],
      ];
      const read = await processFiles(
        [{ filename: 'Izvadak.csv', bytes: statement(lines), targetAccount: 'Giro' }],
        {
          categoryRules: saved.categoryRules,
          categoryNames: categories.map((c) => c.name),
          categories,
        }
      );
      expect(read.categoryGuesses).toEqual(['', '', 'Salary', 'Company money']);
      const ran = await house.post('/api/import/execute', {
        rows: read.rows,
        mapping: autoDetectMapping(read.headers),
        categoryGuesses: read.categoryGuesses,
        defaultCurrency: 'EUR',
      });
      expectOk(expect, ran, 'POST /api/import/execute');
      // Salary has no expenses yet, so the word's rows get a spending one beside it. Company money
      // has, so its row joins them.
      expect(await filed(house, expect, await rowsOf(house, expect, '/api/categories'))).toEqual({
        'Desk for the office': ['expense', 'Company money', 'income'],
        'POS PLAĆANJE TEST SHOP 0000': ['expense', undefined, undefined],
        'PAYROLL TEST CORRECTION': ['expense', undefined, undefined],
        'ZORBLATT TEST 0000': ['expense', 'Salary', 'expense'],
        'QUIMBY TEST 0000': ['expense', 'Company money', 'income'],
      });
      expect(mark(await named(house, expect, 'QUIMBY TEST 0000'))).toEqual({
        by: 'word',
        category: own,
        current: own,
      });
    }
  ),
];
