/** What the Transactions form says of its own: the rules it adds to the runtimes', and how a save went. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  description: 'Describe it in a few words, like Weekly groceries.',
  date: 'Enter the date it happened.',
  category: 'Choose a category from the list.',
  accountExpense: 'Choose the account the money came out of.',
  accountIncome: 'Choose the account the money went into.',

  failure: "Couldn't save the transaction. Try again.",
  cash: "Couldn't create the Cash account. Try again.",
  tag: "Couldn't create the tag. Try again.",
  saved: 'Saved your changes to "{name}".',
  added: 'Added "{name}" to your transactions.',
} as const

export type TransactionFormMessages = typeof EN
export const TRANSACTION_FORM = /* @__PURE__ */ defineCopy('i18n:transactionForm', EN)
