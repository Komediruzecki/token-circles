/** One transaction's sheet (TransactionDetailDrawer.tsx): what it asks, its menu, and what it knows besides. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add transaction',
  copy: 'Duplicate transaction',
  edit: 'Edit transaction',
  details: 'Transaction details',
  close: 'Close transaction details',

  /** The three dots, for a screen reader. */
  more: 'More actions for {name}',
  /** The same, for one with no description. */
  moreForThis: 'More actions for this transaction',
  loanPayment: 'This is a loan payment',
  duplicate: 'Duplicate',
  delete: 'Delete',
  deleteThis: 'Delete transaction "{name}"?',

  type: 'Transaction type',
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  description: 'Description',
  amount: 'Amount',
  amountInfo:
    'How much money moved, as a positive number. The type sets the direction: an expense goes out of the account, income comes into it.',
  date: 'Date',

  /** In the place of the choices until they are read. */
  waiting: select({
    account: 'Loading accounts…',
    category: 'Loading categories…',
    tags: 'Loading tags…',
  }),

  category: 'Category',
  uncategorized: 'Uncategorized',
  newCategory: 'Name of the new category',
  categoriesFailed: "Your categories didn't load.",

  account: 'Account',
  fromAccount: 'From account',
  toAccount: 'To account',
  accountsFailed: "Your accounts didn't load.",
  noAccounts: 'No accounts yet.',
  cashAccount: 'Create a "Cash" account',

  person: 'Person',
  notNamed: 'Not named yet',
  newPerson: 'New person',
  personName: 'Name of the person',
  role: 'Loan role',
  lent: 'Lent',
  lentMeans: 'They owe you',
  borrowed: 'Borrowed',
  borrowedMeans: 'You owe them',
  repaid: 'Repaid',
  repaidByYou: 'You paid it back',
  repaidToYou: 'They paid it back',
  notSet: 'Not set',

  reconciled: 'Reconciled',
  reconciledInfo: 'Matched against your bank statement.',

  tags: 'Tags',
  newTag: 'Name of the new tag',
  tagsFailed: "Your tags didn't load.",
  note: 'Note',

  receipt: 'Receipt',
  addReceipt: 'Add receipt',
  replaceReceipt: 'Replace',
  removeReceipt: 'Remove receipt',
  viewReceipt: 'View {name}',
  /** A picture's own name is not known. */
  attached: 'Attached receipt',
  receiptsLocked: 'Part of Premium',

  currency: 'Currency',
  local: 'Amount in {currency}',
  localSaved: 'Saved as {amount}.',
  localAtRate: 'Comes to {amount} at this rate.',
  localUnsaid: 'Counts as {amount} until you enter it.',
  rate: '1 {foreign} in {base}',
  beneficiary: 'Beneficiary',
  beneficiaryInfo: 'Who you paid.',
  payor: 'Payor',
  payorInfo: 'Who paid you.',

  /** Two bank lines or more that are one transfer. */
  builtFrom: plural({
    one: 'Built from {n} imported row',
    other: 'Built from {n} imported rows',
  }),
  arrived: 'Arrived on {date}.',
  unlink: 'Unlink',
  unlinking: 'Unlinking…',
  separate: 'Separate',
  separating: 'Separating…',
} as const

export type TransactionSheetMessages = typeof EN
export const TX_SHEET = /* @__PURE__ */ defineCopy('i18n:transactionSheet', EN)
