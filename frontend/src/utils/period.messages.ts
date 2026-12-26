/** What a period is called, on its pills, in its header and by the arrows beside it (period.ts). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  // Behind a pill that shows the month's name alone.
  thisMonth: 'This month ({month})',
  lastMonth: 'Last month ({month})',
  yearToDate: 'Year to date',
  last30: 'Last 30 days',
  last90: 'Last 90 days',
  all: 'All time',
  /** The same four on a phone, where a pill has room for a few letters. */
  short: select({ ytd: 'YTD', last30: '30D', last90: '90D', all: 'All' }),
  allOfYear: 'All of {year}, January to December',
  custom: 'Custom range',
  /** The months a window spans: "January 2025 to December 2025". */
  months: '{first} to {last}',
  // The arrows beside a period, by what one press moves it.
  previous: select({ month: 'Previous month', year: 'Previous year', period: 'Previous period' }),
  next: select({ month: 'Next month', year: 'Next year', period: 'Next period' }),
} as const

export type PeriodMessages = typeof EN
export const PERIOD = /* @__PURE__ */ defineCopy('i18n:period', EN)
