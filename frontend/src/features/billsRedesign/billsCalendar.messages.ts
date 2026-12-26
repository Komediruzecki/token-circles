/** The calendar of Bills, and the sheet of a day in it (RecurringCalendar.tsx). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Billing calendar',
  navigation: 'Calendar month navigation',
  previous: 'Previous month',
  next: 'Next month',
  /** The strip of the next few, on a phone. */
  nextDue: 'Next due charges',
  loading: 'Loading calendar...',
  /** On the day of the bill that is due next. */
  soonest: 'Next',
  day: plural({ one: '{month} {day}: {n} charge', other: '{month} {day}: {n} charges' }),
  // Under the days: how many are due that month, how many of them are paid, and what they cost.
  scheduled: plural({ other: '{n} scheduled · {paid}' }),
  paidOfThem: plural({ other: '{n} paid' }),
  pace: '{amount}/mo pace',

  // The sheet of a day.
  closeDay: 'Close day details',
  dayTotal: plural({
    one: '{n} scheduled charge · {amount} total',
    other: '{n} scheduled charges · {amount} total',
  }),
  /** After its category, or which of the two it is. */
  overdue: '{kind} · Overdue',
  paid: 'Paid',
  pay: 'Pay',
  paying: 'Paying...',
} as const

export type BillsCalendarMessages = typeof EN
export const BILLS_CALENDAR = /* @__PURE__ */ defineCopy('i18n:billsCalendar', EN)
