/** Add transaction, one question at a time (GuidedOrbit.tsx). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: 'Add transaction',
  /** The question in the ring, by the step. */
  asks: select({ amount: 'HOW MUCH?', category: 'CATEGORY', confirm: 'CONFIRM' }),
  expense: 'Expense',
  income: 'Income',
  /** The key that takes the last digit back. */
  delete: 'Delete',

  loadingCategories: 'Loading your categories…',
  categoriesNotLoaded: "Your categories didn't load.",
  noCategories: select({
    expense: 'No expense categories yet. Add one on the Categories page.',
    income: 'No income categories yet. Add one on the Categories page.',
  }),

  // The last step.
  category: 'Category',
  account: 'Account',
  noAccount: 'None',
  loadingAccounts: 'Loading…',
  accountsNotLoaded: "Didn't load. Tap to try again.",
  date: 'Date',
  note: 'Note',
  addNote: 'Add a note',

  back: 'Back',
  add: 'Add {amount}',
  adding: 'Adding…',
  added: 'Added',
  more: 'Transfer or more fields',

  // Said when it could not be added.
  categoryGone: "That category isn't in this profile anymore. Pick one again.",
  accountGone: "That account isn't in this profile anymore. Check the account and add it again.",
  notSaved: "Couldn't save the entry. Try again.",
} as const

export type QuickEntryMessages = typeof EN
export const QUICK_ENTRY = /* @__PURE__ */ defineCopy('i18n:quickEntry', EN)
