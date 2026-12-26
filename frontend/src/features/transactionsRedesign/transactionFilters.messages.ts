/** The sheet of filters over Transactions on a phone (TransactionFilterSheet.tsx). Its name is in transactionTools.messages.ts. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  matches: plural({ one: '{n} entry matches', other: '{n} entries match' }),
  close: 'Close filters',
  clear: 'Clear',

  categories: 'Categories',
  byCategory: 'Filter by category',
  allCategories: 'All categories',
  categoriesNotLoaded: "Your categories didn't load.",

  accounts: 'Accounts',
  byAccount: 'Filter by account',
  allAccounts: 'All accounts',
  accountsNotLoaded: "Your accounts didn't load.",
  /** What kind of account it is, beside a name that doesn't say so. */
  kind: select({
    giro: 'Checking',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit',
  }),

  tags: 'Tags',
  byTag: 'Filter by tag',
  allTags: 'All tags',
  noTags: 'No tags created yet.',
  loadingTags: 'Loading tags...',
  tagsNotLoaded: "Your tags didn't load.",

  reconciled: 'Show reconciled',
  reconciledSwitch: 'Show reconciled transactions',
  reset: 'Reset filters',
  show: plural({ one: 'Show {n} entry', other: 'Show {n} entries' }),
} as const

export type TransactionFiltersMessages = typeof EN
export const FILTERS = /* @__PURE__ */ defineCopy('i18n:transaction-filters', EN)
