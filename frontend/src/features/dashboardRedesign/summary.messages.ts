/** The Summary: its four figures, and what stands in their place for a month that has not started. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Summary',
  figures: 'Summary figures',
  figure: select({
    networth: 'Net worth',
    income: 'Income',
    expenses: 'Expenses',
    kept: 'Kept',
  }),
  trace: select({
    networth: 'Trace Net worth',
    income: 'Trace Income',
    expenses: 'Trace Expenses',
    kept: 'Trace Kept',
  }),
  // Beside net worth, which no period filters.
  today: 'Today',
  arrow: select({ up: 'Up', down: 'Down', level: 'Level' }),
  ofIncome: '{percent} of income',
  incomeLessExpenses: 'Income minus expenses',

  // What each figure sums.
  allAccounts: 'Sum of all account balances right now (not period-filtered)',
  moneyAndProperty:
    'Money and property today, less what the counted loans still owe (not period-filtered)',
  incomeIn: 'Sum of income transactions in {period}',
  expensesIn: 'Sum of expense transactions in {period}',
  keptIn: 'Income minus expenses in {period}',

  noEntries: 'No entries in {period} yet.',
  addFirst: 'Add the first one with the add button.',

  // A month that has not started.
  startsTomorrow: '{month} starts tomorrow.',
  startsIn: plural({
    one: '{month} starts in {n} day.',
    other: '{month} starts in {n} days.',
  }),
  billsDue: 'Bills due',
  billsNotLoaded: "Couldn't load the bills due.",
  bills: plural({ one: '{n} bill due', other: '{n} bills due' }),
  allBills: plural({ one: 'All {n} bill', other: 'All {n} bills' }),
  budget: 'Budget',
  budgetNotLoaded: "Couldn't load the budget.",
} as const

export type SummaryMessages = typeof EN
export const SUMMARY = /* @__PURE__ */ defineCopy('i18n:summary', EN)
