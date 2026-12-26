/** The command bar: an entry typed in one line (CommandBar.tsx). It shares words with quickEntry. */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  title: 'Quick entry command bar',
  field: 'Quick entry',
  // Entries as a person may type them. The bar has to understand them (core/entry/parseEntry.ts).
  example: 'Try “coffee 4.50” or “salary 3000”',
  /** The same on a phone, where the line has room for one. */
  exampleShort: 'Try “coffee 4.50”',

  // The chips: what each holds, in front of it, and what an empty one asks for.
  amount: 'amount',
  noAmount: 'add an amount',
  account: 'account',
  date: 'date',
  note: 'note',
  noCategory: 'pick category',
  loadingCategories: 'loading categories',
  categoriesNotLoaded: "categories didn't load",
  retry: 'retry',
  retryCategories: 'Retry loading categories',
  repeats: select({ weekly: 'weekly', monthly: 'monthly', yearly: 'yearly' }),
  repeatsAbout: 'Recurring entries live in the Recurring section for now',

  // Said when there is nothing to add yet.
  needsAmount: 'Add an amount to land it',
  needsCategory: 'Pick a category to land it',
  needsRetry: "Your categories didn't load. Use retry on the category chip.",

  // What each key does, behind it.
  keyAdd: 'add',
  keyAddMore: 'add & keep going',
  keyClose: 'close',
  add: 'Add entry',
} as const

export type CommandBarMessages = typeof EN
export const COMMAND_BAR = /* @__PURE__ */ defineCopy('i18n:commandBar', EN)
