/** One transaction's sheet (TransactionDetailDrawer.tsx): its menu, and the rows under its fields. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  /** The three dots, for a screen reader. */
  more: 'More actions for {name}',
  /** The same, for one with no description. */
  moreForThis: 'More actions for this transaction',
  loanPayment: 'This is a loan payment',
  duplicate: 'Duplicate',
  delete: 'Delete',
  deleteThis: 'Delete transaction "{name}"?',

  reconciled: 'Reconciled',
  reconciledInfo: 'Matched against your bank statement.',

  receipt: 'Receipt',
  addReceipt: 'Add receipt',
  replaceReceipt: 'Replace',
  removeReceipt: 'Remove receipt',
  viewReceipt: 'View {name}',
  /** A picture's own name is not known. */
  attached: 'Attached receipt',
  receiptsLocked: 'Part of Premium',
} as const

export type TransactionSheetMessages = typeof EN
export const TX_SHEET = /* @__PURE__ */ defineCopy('i18n:transactionSheet', EN)
