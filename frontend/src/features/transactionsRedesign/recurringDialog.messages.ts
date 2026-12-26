/** Adding and changing a recurring transaction (RecurringDialog.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add recurring transaction',
  edit: 'Edit recurring transaction',
  close: 'Close recurring transaction',

  type: 'Type',
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  description: 'Description',
  amount: 'Amount',
  repeats: 'Repeats',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  nextDate: 'Next date',
  lastDay: 'Last day of every month',
  category: 'Category',
  newCategory: 'Name of the new category',
  account: 'Account',
  fromAccount: 'From account',
  toAccount: 'To account',
  note: 'Note',
} as const

export type RecurringDialogMessages = typeof EN
export const RECURRING_DIALOG = /* @__PURE__ */ defineCopy('i18n:recurringDialog', EN)
