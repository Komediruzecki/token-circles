/** Adding and changing a bill or a subscription (BillEditorDialog.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  addBill: 'Add bill',
  addSubscription: 'Add subscription',
  editBill: 'Edit bill',
  editSubscription: 'Edit subscription',
  close: 'Close bill dialog',
  save: 'Save',
  adding: 'Adding…',

  kind: 'Type',
  bill: 'Bill',
  subscription: 'Subscription',
  name: 'Name',
  amount: 'Amount',
  repeats: 'Repeats',
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: '2 weeks',
  monthly: 'Monthly',
  yearly: 'Yearly',
  due: 'Due date',
  category: 'Category',
  newCategory: 'Name of the new category',
  autopay: 'Autopay',
  autopayInfo:
    "The app records the payment on its due date. On an account you import, your bank's line is the payment instead.",

  // What an edit knows about the bill besides.
  paid: 'Paid {date}',
  markUnpaid: 'Mark unpaid',
  undoing: 'Undoing…',
  payee: 'Paid by charges that say "{words}"',
  forgetPayee: 'Forget payee',
  forgetting: 'Forgetting…',
  forgetFailed: "Couldn't forget the payee. Try again.",
  loanPayment: 'A loan payment',
  /** The three dots, for a screen reader. */
  more: 'More actions for {name}',
} as const

export type BillEditorMessages = typeof EN
export const BILL_EDITOR = /* @__PURE__ */ defineCopy('i18n:billEditor', EN)
