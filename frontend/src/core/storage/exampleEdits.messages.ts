/** What a person added to the example data or changed in it, by kind (exampleEdits, idb.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  transactions: plural({ one: '{n} transaction', other: '{n} transactions' }),
  accounts: plural({ one: '{n} account', other: '{n} accounts' }),
  bills: plural({ one: '{n} bill', other: '{n} bills' }),
  budgets: plural({ one: '{n} budget', other: '{n} budgets' }),
  goals: plural({ one: '{n} goal', other: '{n} goals' }),
  loans: plural({ one: '{n} loan', other: '{n} loans' }),
  categories: plural({ one: '{n} category', other: '{n} categories' }),
  people: plural({ one: '{n} person', other: '{n} people' }),
  balanceChecks: plural({ one: '{n} balance check', other: '{n} balance checks' }),
  holdings: plural({ one: '{n} holding', other: '{n} holdings' }),
  tags: plural({ one: '{n} tag', other: '{n} tags' }),
} as const

export type ExampleEditsMessages = typeof EN
export const EDITS = /* @__PURE__ */ defineCopy('i18n:example-edits', EN)
