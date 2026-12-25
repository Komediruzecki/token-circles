/** Dashboard: its section lines and the month line. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  spending: 'Spending',
  yourYear: 'Your year',
  progress: 'Progress',
  monthRunning: plural({
    one: '{month}: day {day} of {days}, {n} day with bills still to come',
    other: '{month}: day {day} of {days}, {n} days with bills still to come',
  }),
  monthAhead: plural({
    one: '{month}: not started, {n} day with bills still to come',
    other: '{month}: not started, {n} days with bills still to come',
  }),
  due: '{date}: {bills}',
} as const

export type DashboardMessages = typeof EN
export const DASHBOARD = /* @__PURE__ */ defineCopy('i18n:dashboard', EN)
