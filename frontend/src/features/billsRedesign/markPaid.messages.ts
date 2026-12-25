/** Mark paid's sheet: which charge paid a bill, or that it was paid outside the app. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Mark paid',
  close: 'Close Mark paid',
  /** The same sheet for a missed payment, which its row's "Link a transaction" opens. */
  missedTitle: 'Link a transaction',
  missedClose: 'Close Link a transaction',
  /** What it takes and when, beside the name. */
  due: '{amount} due {day}',
  looking: 'Looking for its charge...',
  notRead: "Couldn't load the charges near its date. You can still mark it paid outside the app.",
  alreadyPaid: 'Already paid for this period.',
  none: 'No matching charge yet.',
  which: 'Which charge paid it?',
  noDescription: 'No description',
  others: plural({
    one: 'Show {n} other charge near the date',
    other: 'Show {n} other charges near the date',
  }),
  outside: 'Paid outside the app',
  addExpense: 'Also add it to my transactions',
  later: "If your bank's charge arrives later, it takes this one's place.",
  link: 'Link this charge',
  markPaid: 'Mark paid',
  /** The button's words until something is chosen, which is why it waits. */
  choose: 'Choose what paid it',
} as const

export type MarkPaidMessages = typeof EN
export const MARK_PAID = /* @__PURE__ */ defineCopy('i18n:mark-paid', EN)
