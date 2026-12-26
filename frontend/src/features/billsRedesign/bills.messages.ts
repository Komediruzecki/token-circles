/** Bills: its section lines, the words on its wheel, and when an item is due (clusterRecurringItems.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  thisMonth: 'This month',
  everyPayment: 'Every payment',
  wheel:
    'Each circle is a category, as large as what it costs a month. Turn the wheel or tap a circle to see its bills.',
  categoryColors: 'Category colors',
  colorsDone: 'Done',
  // Why a circle takes no color.
  severalCategories: 'Several categories',
  noCategory: 'No category yet',
  notYours: 'Shared with you',
  /** The button that looks through the transactions for subscriptions. */
  scan: 'Scan',
  /** The button that opens the list of known services to pick from. */
  catalog: 'Catalog',

  // When an item is due, in the short: on a circle, in a list.
  paid: 'Paid',
  paidUntil: 'Paid until {day}',
  overdue: plural({ other: '{n}d overdue' }),
  dueToday: 'Due today',
  dueTomorrow: 'Due tomorrow',
  dueIn: plural({ other: 'Due in {n}d' }),
  /** Several small categories in one circle, and an item without one. */
  other: 'Other',

  // One item's sheet (RecurringDetailDrawer.tsx).
  /** The three dots, for a screen reader. */
  more: 'More actions for {name}',
  closeItem: 'Close item details',
  regularBill: 'Regular bill',
  subscription: 'Subscription',
  // As a category is often named: then the line under a name says it once.
  regularBills: 'Regular bills',
  subscriptions: 'Subscriptions',
  /** Its category, and which of the two it is. */
  categoryAndKind: '{category} · {kind}',
  aMonth: 'A month',
  aYear: 'A year',
  autopay: 'Autopay',
  autopayOn: 'On',
  autopayOff: 'Off',
  paused: 'Paused',
  /** Paid, with nothing to say how. */
  paidNow: 'Paid this cycle',
  markPaid: 'Mark paid',
  paying: 'Paying…',
  edit: 'Edit',
  pause: 'Pause',
  resume: 'Resume',
  delete: 'Delete',
  deleteThis: 'Delete {name}?',
  cantUndo: 'This can’t be undone.',
} as const

export type BillsMessages = typeof EN
export const BILLS = /* @__PURE__ */ defineCopy('i18n:bills', EN)
