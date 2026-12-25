/**
 * Why a set of bank import rules is refused, what a file of rules warns of, and what a rule half filled
 * in is marked with: word for word, and in the test language. The rules are held by rulesSpec.test.ts,
 * rulesSpecPlannerRules.test.ts and rulesCheck.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { ACCOUNT_TYPES } from '../../../../../shared/accountSchema'
import {
  BANK_IMPORT_RULES_MESSAGES,
  checkBankImportRulesSpec,
  MAX_ACCOUNT_TYPES,
  MAX_CATEGORY_NAME_LEN,
  MAX_CATEGORY_RULES,
  MAX_COUNTERPARTS,
  MAX_KEYWORD_LEN,
  MAX_KEYWORDS_PER_RULE,
  MAX_NAME_ROLES,
  MAX_NOTES_LEN,
  MAX_OWN_ACCOUNTS,
  MAX_TRANSFER_KEYWORDS,
  mergeBankImportRulesSpec,
  parseRulesCsv,
} from '../../../../../shared/bankImport/rulesSpec'
import {
  MAX_SUB_ACCOUNT_PHRASE_LEN,
  MAX_SUB_ACCOUNT_PHRASES,
} from '../../../../../shared/bankImport/subAccounts'
import { withLanguage } from '../../../../../shared/i18n/testing'
import { MAX_LINK_WINDOW_DAYS } from '../../../../../shared/transferLinks'
import { checkBankRuleDrafts } from '../rulesCheck'
import type { BankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'

const RULE = { category: 'GROUP-A', keywords: ['WORD-A'] }
/** What a set of rules with these parts is refused for. */
const refused = (parts: object) => {
  const checked = checkBankImportRulesSpec({ version: 1, categoryRules: [RULE], ...parts })
  return checked.ok ? [] : Object.values(checked.fields)
}
const csv = (...rows: string[]) => {
  const read = parseRulesCsv(rows.join('\n'))
  return read.ok ? [] : Object.values(read.fields)
}
const spec = (parts: object): BankImportRulesSpec => {
  const checked = checkBankImportRulesSpec({ version: 1, categoryRules: [RULE], ...parts })
  if (!checked.ok) throw new Error(JSON.stringify(checked.fields))
  return checked.value
}
/** What replacing rules with these parts by `next` warns of. */
const replacing = (transferRules: object, next: object = {}) =>
  mergeBankImportRulesSpec(spec({ transferRules }), spec(next), 'replace').diff.warnings
const half = (category: string, keywords: string, signature: string, account: string) =>
  Object.values(
    checkBankRuleDrafts({
      categoryRules: [{ category, keywords }],
      counterparts: [{ signature, account }],
    })
  )
const many = (count: number, one: (n: number) => string) =>
  Array.from({ length: count }, (_, n) => one(n))
const byName = (count: number, value: string) =>
  Object.fromEntries(many(count, (n) => `NAME-${n}`).map((name) => [name, value]))

const SAYS: readonly (readonly [string, () => unknown[], string[]])[] = [
  [
    'a set of rules',
    () => [
      ...Object.values((checkBankImportRulesSpec('x') as { fields: object }).fields),
      BANK_IMPORT_RULES_MESSAGES.strategy,
      ...refused({ version: 2 }),
      ...refused({ mode: 'x' }),
      ...refused({ baseGroup: 'x' }),
      ...refused({ notes: 'x'.repeat(MAX_NOTES_LEN + 1) }),
    ],
    [
      'Send the bank import rules as a JSON object.',
      'Choose strategy "merge" or "replace".',
      'Only rules version 1 is supported.',
      'Choose mode "extend" or "replace".',
      'Choose a supported base group: croatian, worldwide.',
      `Keep notes to ${MAX_NOTES_LEN} characters or fewer.`,
    ],
  ],
  [
    'its rules by keyword',
    () => [
      ...refused({ categoryRules: 'x' }),
      ...refused({ categoryRules: Array.from({ length: MAX_CATEGORY_RULES + 1 }, () => RULE) }),
      ...refused({ categoryRules: [{ ...RULE, category: '' }] }),
      ...refused({ categoryRules: [{ ...RULE, formerly: 'x' }] }),
      ...refused({ categoryRules: [{ ...RULE, keywords: [] }] }),
      ...refused({ categoryRules: [{ ...RULE, keywords: ['x'.repeat(MAX_KEYWORD_LEN + 1)] }] }),
    ],
    [
      'Send categoryRules as a list of { category, keywords } rules.',
      `Keep categoryRules to ${MAX_CATEGORY_RULES} rules or fewer.`,
      `Give each rule a category name (1 to ${MAX_CATEGORY_NAME_LEN} characters).`,
      'Send formerly as a list of previous category names.',
      `Give each rule 1 to ${MAX_KEYWORDS_PER_RULE} non-empty keywords.`,
      `Keep each keyword between 1 and ${MAX_KEYWORD_LEN} characters.`,
    ],
  ],
  [
    'its rules for a transfer',
    () => [
      ...refused({ transferRules: 'x' }),
      ...refused({ transferRules: { ownAccounts: 'x' } }),
      ...refused({ transferRules: { keywords: 'x' } }),
      ...refused({ transferRules: { counterparts: 'x' } }),
    ],
    [
      'Send transferRules as an object with ownAccounts, keywords, and counterparts.',
      `Send up to ${MAX_OWN_ACCOUNTS} non-empty account names in transferRules.ownAccounts.`,
      `Send up to ${MAX_TRANSFER_KEYWORDS} non-empty keywords in transferRules.keywords.`,
      `Send up to ${MAX_COUNTERPARTS} signature-to-account mappings in transferRules.counterparts.`,
    ],
  ],
  [
    'its names, accounts and phrases',
    () => [
      ...refused({ nameRoles: byName(MAX_NAME_ROLES + 1, 'income') }),
      ...refused({ nameRoles: { x: 'x' } }),
      ...refused({ accountTypes: byName(MAX_ACCOUNT_TYPES + 1, 'savings') }),
      ...refused({ accountTypes: { x: 'x' } }),
      ...refused({ subAccountPhrases: 'x' }),
      ...refused({ subAccountPhrases: ['x'.repeat(MAX_SUB_ACCOUNT_PHRASE_LEN + 1)] }),
    ],
    [
      `Send nameRoles as an object of up to ${MAX_NAME_ROLES} names, each set to "account", "income", "expense", "excluded" or "loan".`,
      'Set each name in nameRoles to "account", "income", "expense", "excluded" or "loan".',
      `Send accountTypes as an object of up to ${MAX_ACCOUNT_TYPES} account names, each set to an account type.`,
      `Set each account in accountTypes to one of: ${ACCOUNT_TYPES.join(', ')}.`,
      `Send subAccountPhrases as a list of up to ${MAX_SUB_ACCOUNT_PHRASES} phrases.`,
      `Write each phrase as the start of the bank's own wording, such as "To pocket", in ${MAX_SUB_ACCOUNT_PHRASE_LEN} characters or fewer: some words of it, with <CCY> for a currency code and <name> for a sub-account's name (twice at most).`,
    ],
  ],
  [
    'its handling',
    () => [
      ...refused({ handling: 'x' }),
      ...refused({ handling: { x: 'x' } }),
      ...refused({ handling: { linkWindowDays: 'x' } }),
      ...refused({ handling: { reviewWindowDays: 'x' } }),
      ...refused({ handling: { autoLinkFrom: 'x' } }),
      ...refused({ handling: { mirroredMoves: 'x' } }),
      ...refused({ handling: { swappedColumns: 'x' } }),
    ],
    [
      'Send handling as an object with any of: accountInCategory, transferWithCategory, swappedColumns, mirroredMoves, linkWindowDays, reviewWindowDays, autoLinkFrom.',
      'Send handling as an object with any of: accountInCategory, transferWithCategory, swappedColumns, mirroredMoves, linkWindowDays, reviewWindowDays, autoLinkFrom.',
      `Set handling.linkWindowDays to a whole number of days from 0 to ${MAX_LINK_WINDOW_DAYS}.`,
      `Set handling.reviewWindowDays to a whole number of days from 0 to ${MAX_LINK_WINDOW_DAYS}.`,
      'Set handling.autoLinkFrom to a day as YYYY-MM-DD, or to an empty value so every pair may link on its own.',
      'Choose "link" or "keep-both" for handling.mirroredMoves.',
      'Choose "reread" or "as-written" for handling.swappedColumns.',
    ],
  ],
  [
    'a sheet of rules',
    () => [...csv(''), ...csv('GROUP-A,WORD-A', 'GROUP-A'), ...csv('GROUP-A,,x')],
    [
      'Provide at least one category,keyword row in the CSV.',
      'Each CSV row needs a category and a keyword (category,keyword), or a category and a role (category,,role).',
      'Set the role column to "account", "income", "expense", "excluded" or "loan", or leave it empty.',
    ],
  ],
  [
    'what a file of rules warns of',
    () => [
      ...replacing(
        { counterparts: { A: 'ACCOUNT-A' }, keywords: ['ONE'] },
        {
          categoryRules: [
            { category: 'GROUP-A', keywords: ['abc', 'word-a'] },
            { category: 'GROUP-B', keywords: ['word-a'] },
          ],
        }
      ),
      ...replacing({
        counterparts: { A: 'ACCOUNT-A', B: 'ACCOUNT-A' },
        keywords: ['ONE', 'TWO', 'THREE'],
      }),
    ],
    [
      'Short keyword "abc" (3 chars) may match inside unrelated descriptions.',
      'Keyword "word-a" appears in multiple categories (GROUP-A, GROUP-B); earlier rule wins.',
      'Replacing stored rules will remove 1 existing transfer counterpart mapping.',
      'Replacing stored rules will remove 1 existing transfer keyword.',
      'Replacing stored rules will remove 2 existing transfer counterpart mappings.',
      'Replacing stored rules will remove 3 existing transfer keywords.',
    ],
  ],
  [
    'a rule half filled in',
    () => [...half('GROUP-A', '', 'SIGN-A', ''), ...half('', 'WORD-A', '', 'ACCOUNT-A')],
    [
      'Add a keyword to match, like "konzum", or remove the rule.',
      'Choose the account this signature stands for, or remove it.',
      'Name the category these keywords file into, or remove the rule.',
      "Add the text that marks this account, like a card's last 4 digits, or remove it.",
    ],
  ],
]

describe('what is said of the bank import rules', () => {
  it.each(SAYS)('%s', (_name, says, english) => {
    expect(says()).toEqual(english)
  })

  it.each(SAYS)('%s, in the test language', (_name, says) => {
    for (const sentence of withLanguage('en-XA', says)) expect(sentence).toMatch(/^⟦.*⟧$/)
  })
})
