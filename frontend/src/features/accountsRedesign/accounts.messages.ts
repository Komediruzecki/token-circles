/** Accounts: its section line, the sheet of one account (AccountDetailDrawer.tsx) and the circles (AccountCircles.tsx). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  balances: 'Balances',

  // The sheet of one account. The three dots, for a screen reader.
  more: 'More actions for {name}',
  deleteThis: 'Delete this account?',
  close: 'Close account details',
  worth: 'Worth',
  balance: 'Current balance',
  checked: 'Checked {day}',
  started: 'Started {day}',
  noCheck: 'No balance check yet',
  /** What may be owed on a card, and how far an account may go below zero. */
  limit: 'Limit {amount}',
  overdraft: 'Overdraft {amount}',
  /** What borrowing on it costs in a year: "12.9% APR". */
  rate: '{rate} APR',
  worksBack:
    'Until {day}, the app works this balance back from your first check: its balance less the rows in between.',
  addOpening: 'Add opening balance',
  toReview: plural({
    one: '{n} balance check to review',
    other: '{n} balance checks to review',
  }),
  review: 'Review',
  edit: 'Edit account',
  updateValue: 'Update value',
  balanceCheck: 'Balance check',

  recent: 'Recent transactions',
  allEntries: 'All entries',
  noEntries: 'No transactions recorded on this account yet.',
  loadingEntries: 'Loading transactions...',
  entriesNotLoaded: "This account's transactions didn't load.",
  untitled: 'Untitled entry',

  // The circles.
  noCircles: 'No accounts to plot yet.',
  /** What they add up to, in the middle and in a sentence. */
  sum: select({ worth: 'Net worth', money: 'Money' }),
  circles: select({
    worth: 'Account circles showing net worth {total}',
    money: 'Account circles showing money {total}',
  }),
  circlesOf: select({
    worth: 'Account circles showing net worth {total} across {accounts}',
    money: 'Account circles showing money {total} across {accounts}',
  }),
  count: plural({ one: '{n} account', other: '{n} accounts' }),
  openCircle: '{name}: {amount}. Open account details.',
  kindLabel: 'Type',
  balanceLabel: 'Balance',
  kind: select({
    giro: 'Checking',
    savings: 'Savings',
    ib: 'Investment',
    cash: 'Cash',
    credit: 'Credit card',
    property: 'Property',
    other: 'Other account',
  }),
} as const

export type AccountsMessages = typeof EN
export const ACCOUNTS = /* @__PURE__ */ defineCopy('i18n:accounts', EN)
