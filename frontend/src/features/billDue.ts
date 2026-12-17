/**
 * When a bill falls due next, as the Bills page, its subscription cards and the Dashboard say it.
 *
 * Both runtimes answer each bill's next_due_date (shared/billSchedule.ts): the day it falls due
 * this period, overdue once that day has passed unpaid, and the next period's once it is paid. The
 * pages read due_date, the first date the bill was saved with, which never moves: a monthly bill
 * saved in August said "49 days overdue" in October, paid or not, and sat with the overdue bills.
 *
 * Dates are read on this calendar. `new Date('2026-10-20')` is midnight UTC, which is the 19th
 * anywhere west of Greenwich.
 */
import { daysFrom } from '../../../shared/billSchedule'
import { addCalendarMonths, addDays } from '../../../shared/calendarMonths'
import { formatDate } from '../../../shared/dateFormat'
import { localToday } from '../utils/period'

/** What a page holds of a bill's dates. */
export interface DueBill {
  /** The first date the bill falls due, as it was saved. */
  due_date: string
  /** The date it falls due next, as the runtimes work it out. */
  next_due_date?: string | null
}

/** The date the bill falls due next: next_due_date, or the first one for an answer without it. */
export const nextDue = (bill: DueBill): string => bill.next_due_date || bill.due_date

/** Days from today to the date the bill falls due next: 0 is today, below 0 is overdue. */
export const daysToDue = (bill: DueBill, today: string = localToday()): number =>
  daysFrom(today, nextDue(bill))

/** "Due today", "Due tomorrow", "Due in 12 days", "1 day overdue", "5 days overdue". */
export function dueInWords(days: number): string {
  if (days < -1) return `${-days} days overdue`
  if (days === -1) return '1 day overdue'
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return `Due in ${days} days`
}

/** "20 Oct 2026", or "20 Oct" without the year, read without a clock. */
export function dueDateLabel(date: string, withYear = true): string {
  return formatDate(date, withYear ? 'day' : 'dayMonth')
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`

/** How far ahead `date` is, in the words a person counts it in: days, weeks, months or years. */
function distanceWords(today: string, date: string): string {
  const days = daysFrom(today, date)
  if (days < 14) return plural(days, 'day')
  if (days < 56) return plural(Math.floor(days / 7), 'week')
  const [y1, m1, d1] = today.split('-').map(Number)
  const [y2, m2, d2] = date.split('-').map(Number)
  const months = (y2! - y1!) * 12 + (m2! - m1!) - (d2! < d1! ? 1 : 0)
  return months < 24 ? plural(months, 'month') : plural(Math.floor(months / 12), 'year')
}

/** A date half a year or more ahead: a year typed one too high, more likely than a wrong day. */
const YEAR_SLIP_DAYS = 183

/**
 * What the bill editor says under a date more than one period ahead of today, or null. A monthly
 * bill saved 8 months out read "Due in 255 days", and the editor took it without a word: its year
 * had been moved on by one. Only a warning: a bill can start later than its first period.
 */
export function farDateWarning(
  date: string,
  frequency: string,
  kind: 'bill' | 'subscription',
  today: string = localToday()
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || formatDate(date) === date) return null
  const period = ['weekly', 'biweekly', 'yearly'].includes(frequency) ? frequency : 'monthly'
  const oneOn =
    period === 'weekly'
      ? addDays(today, 7)
      : period === 'biweekly'
        ? addDays(today, 14)
        : addCalendarMonths(today, period === 'yearly' ? 12 : 1)
  if (date <= oneOn) return null
  const question =
    daysFrom(today, date) >= YEAR_SLIP_DAYS ? 'Is the year right?' : 'Is the date right?'
  return `That's ${distanceWords(today, date)} away, and this ${kind} is ${period}. ${question}`
}
