/** What Mark paid and its undo say, and how a bill's last payment was made. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  // By the kind of the payment (shared/billPayments.ts).
  how: select({
    outside: 'Paid outside the app · {day}',
    recorded: 'Expense added · {day}',
    autopay: 'Autopay recorded it · {day}',
    linked: 'Linked to a charge · {day}',
  }),
  marked: 'Marked "{bill}" paid.',
  markedNoUndo: 'Marked "{bill}" paid. To undo it, open the bill.',
  replaced: 'Removed your payment. The bank\'s charge pays "{bill}".',
  notMarked: "Couldn't mark the bill paid. Try again.",
  undo: 'Undo',
  unpaid: '"{bill}" is unpaid again.',
  alreadyUndone: 'That payment was already undone.',
  notUndone: "Couldn't undo the payment. Try again.",
  billGone: 'That bill was already deleted.',
} as const

export type BillPaymentMessages = typeof EN
export const BILL_PAYMENT = /* @__PURE__ */ defineCopy('i18n:billPayment', EN)
