/** When a bill falls due, and what its editor says of a date that is far away. */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  today: 'Due today',
  tomorrow: 'Due tomorrow',
  inDays: plural({ one: 'Due in {n} day', other: 'Due in {n} days' }),
  overdue: plural({ one: '{n} day overdue', other: '{n} days overdue' }),

  // How far away a date is, in a sentence below.
  days: plural({ one: '{n} day', other: '{n} days' }),
  weeks: plural({ one: '{n} week', other: '{n} weeks' }),
  months: plural({ one: '{n} month', other: '{n} months' }),
  years: plural({ one: '{n} year', other: '{n} years' }),
  farBill: select({
    weekly: "That's {away} away, and this bill is weekly.",
    biweekly: "That's {away} away, and this bill is biweekly.",
    monthly: "That's {away} away, and this bill is monthly.",
    yearly: "That's {away} away, and this bill is yearly.",
  }),
  farSubscription: select({
    weekly: "That's {away} away, and this subscription is weekly.",
    biweekly: "That's {away} away, and this subscription is biweekly.",
    monthly: "That's {away} away, and this subscription is monthly.",
    yearly: "That's {away} away, and this subscription is yearly.",
  }),
  rightYear: 'Is the year right?',
  rightDate: 'Is the date right?',
} as const

export type BillDueMessages = typeof EN
export const BILL_DUE = /* @__PURE__ */ defineCopy('i18n:billDue', EN)
