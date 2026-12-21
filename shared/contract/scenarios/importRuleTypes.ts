import { autoDetectMapping } from '../../importMapping';
import { processFiles } from '../../bankImport/process';
import { checkBankImportRulesSpec, resolveEffectiveRules } from '../../bankImport/rulesSpec';
import { listTransactions, rowsOf } from '../helpers';
import { expectOk, scenario } from '../types';
import type { CategoryRuleSet } from '../../bankImport/types';
import type { ContractApi, Expect, Json } from '../types';

// A bank statement's rows run through the keyword rules, as the Bank Imports tab runs them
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
      // The guard limits only what a keyword guesses (shared/bankImport/classify.ts). A category
      // the sheet gives is the person's, and no keyword rule reads it: the row keeps Salary.
      // Which Salary it files under is shared/importCategories.ts's rule, unchanged here: an
      // expense row goes under the expense category of its name, made beside the income one.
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
];
