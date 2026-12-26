/**
 * The Dashboard's month in week one, and the words a month's change uses (review M6).
 *
 * People who imported August to October on 3 November met a Dashboard of November: "INCOME €0.00",
 * "↓2350.00 vs last month" beside "€2,350.00", and "No flows for November 2026 yet". While Getting
 * started shows, a Dashboard whose month has no entries opens on the latest month that has some and
 * says so: "November has no entries yet. Showing October." A change against the month before names
 * its currency and that month: "↓€2,350.00 vs Oct".
 */
import { shiftMonth } from '../../../shared/calendarMonths'
import { formatDate, monthName as shortMonth } from '../../../shared/dateFormat'
import { monthName } from '../../../shared/orientation'
import { comparedLabel } from '../../../shared/periodComparison'
import { formatCurrency } from '../core/api'
import { DASHBOARD_MONTH } from './dashboardMonth.messages'
import type { Currency } from '../types/models'

/**
 * Whether the week-one month is still to be decided this session: true once, then false. The
 * Dashboard decides it when it is first shown with what it needs, and never moves the month again.
 */
let weekOneMonthTaken = false
export function takeWeekOneMonth(): boolean {
  if (weekOneMonthTaken) return false
  weekOneMonthTaken = true
  return true
}
export function __resetWeekOneMonthForTest(): void {
  weekOneMonthTaken = false
}

/**
 * A month of the Dashboard's charts. Both runtimes answer every month of the window, a month with
 * no entries too, at 0 and 0.
 */
export interface ChartMonth {
  month: string
  income: number
  expense: number
}

/** Whether a chart month holds any income or expense. */
export const monthHasEntries = (m: ChartMonth): boolean => m.income !== 0 || m.expense !== 0

/**
 * The latest month before `current` (YYYY-MM) with entries, when `current` has none; else null.
 * The charts used to list only the months with entries; they list every month now, so a month
 * counts by what it holds.
 */
export function latestMonthWithEntries(
  monthly: readonly ChartMonth[],
  current: string
): string | null {
  const filled = monthly.filter(monthHasEntries)
  if (filled.some((m) => m.month === current)) return null
  let latest: string | null = null
  for (const { month } of filled) {
    if (month < current && (latest === null || month > latest)) latest = month
  }
  return latest
}

/** "November has no entries yet. Showing October.", with the year of a month from another year. */
export function emptyMonthNote(current: string, shown: string): string {
  const named = (month: string) =>
    month.slice(0, 4) === current.slice(0, 4) ? monthName(month) : formatDate(month, 'monthLong')
  return DASHBOARD_MONTH.empty({ month: monthName(current), shown: named(shown) })
}

/** The month before `month` (YYYY-MM). */
function monthBefore(month: string): string {
  return shiftMonth(month.slice(0, 7), -1)
}

export interface MonthChange {
  arrow: '↑' | '↓' | '→'
  direction: 'up' | 'down' | 'level'
  /** The size of the change, in the currency: "€2,350.00". */
  amount: string
  /** "vs Oct": the month the change is against, cut short, or its first days. */
  against: string
}

/**
 * A change of `delta` in `focus` (YYYY-MM) against the month before it. `compared` names the days
 * it was compared with, as the API answers them (comparedWith): "vs 1–14 Oct" while the month
 * runs. Without it, as for net worth (a balance at the end of the month before), the month's name.
 */
export function monthChange(
  delta: number,
  focus: string,
  currency: Currency,
  compared?: { from: string; to: string; partial: boolean } | null
): MonthChange {
  const amount = formatCurrency(Math.abs(delta), currency)
  const level = Math.abs(delta) < 0.005
  return {
    arrow: level ? '→' : delta > 0 ? '↑' : '↓',
    direction: level ? 'level' : delta > 0 ? 'up' : 'down',
    amount,
    against: DASHBOARD_MONTH.against({
      than: compared?.partial
        ? comparedLabel('month', { previous: compared, partial: true })
        : shortMonth(monthBefore(focus)),
    }),
  }
}
