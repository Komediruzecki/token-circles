/** The words that the charts say themselves: a month's figures, a bar's limit, a day of the spending calendar. */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  // A month's income and expenses. What is left of them is "Kept", or "Net" where a page says so.
  inspectMonth: 'Inspect month',
  month: 'Month',
  income: 'Income',
  expenses: 'Expenses',
  transfers: 'Transfers',
  left: select({ Kept: 'Kept', Net: 'Net' }),
  // The same month, read aloud.
  said: select({
    Kept: '{month}: Income {income}, Expenses {expenses}, Kept {left}',
    Net: '{month}: Income {income}, Expenses {expenses}, Net {left}',
  }),
  saidWithTransfers: select({
    Kept: '{month}: Income {income}, Expenses {expenses}, Kept {left}, Transfers {transfers}',
    Net: '{month}: Income {income}, Expenses {expenses}, Net {left}, Transfers {transfers}',
  }),

  // Beside an amount in a list of bars that has a limit: the limit, and how far past it.
  ofLimit: 'of {limit}',
  over: '({amount} over)',

  // A day of the spending calendar.
  futureDay: '{date}, future date',
  spent: 'Spent',
} as const

export type ChartsMessages = typeof EN
export const CHARTS = /* @__PURE__ */ defineCopy('i18n:charts', EN)
