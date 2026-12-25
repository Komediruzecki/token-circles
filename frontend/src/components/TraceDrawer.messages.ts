/** How a figure adds up (TraceDrawer.tsx), and what the Dashboard and Analytics say in it. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  // The entries behind the figure.
  largest: 'Largest entries',
  /** Over a balance, which its entries moved and do not add up to. */
  largestThatMonth: 'Largest entries that month',
  loading: 'Loading the entries…',
  notLoaded: "Couldn't load the entries.",
  none: 'No entries',
  unnamed: 'Transaction',
  open: 'Open in Transactions',
  openSome: plural({
    one: 'Open in Transactions ({n} entry)',
    other: 'Open in Transactions ({n} entries)',
  }),
  /** What the figure is called over its entries in Transactions, and what one of its parts is. */
  named: '{figure} ({days})',
  partOf: '{figure}: {part}',

  // What was counted: the name of a fact, and the fact beside it.
  average: plural({
    one: 'Monthly average over {n} month',
    other: 'Monthly average over {n} months',
  }),
  countedUpTo: 'Counted up to',
  shareOfSpending: 'Share of all spending',
  tag: 'Tag',
  notCounted: 'Not counted',
  /** The categories that stay out of totals, while the page counts them. */
  alsoCounted: 'Also counted',
  profiles: 'Profiles',

  // The figures.
  income: 'Income',
  expenses: 'Expenses',
  kept: 'Kept',
  savingsRate: 'Savings rate',
  keptByIncome: 'Kept divided by income',
  today: 'Today',
  monthEnd: 'At the end of the month',
  accountsLoading: 'Loading the accounts…',
  accountsNotLoaded: "Couldn't load the accounts.",
  noCategory: 'Uncategorized',
} as const

export type TraceMessages = typeof EN
export const TRACE = /* @__PURE__ */ defineCopy('i18n:trace', EN)
