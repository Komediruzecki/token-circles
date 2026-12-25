/** Entries without a category, each with the one to give it (AutoCategorizeModal.tsx). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Auto Categorize',
  close: 'Close modal',
  loading: 'Loading category suggestions...',
  none: 'All transactions are categorized!',

  uncategorized: plural({ one: '{n} uncategorized', other: '{n} uncategorized' }),
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  // Entries whose description already has a category.
  selectAll: plural({ one: 'Select all {n} match', other: 'Select all {n} matches' }),

  pick: 'Pick a category…',
  pickFirst: 'Pick a category first',
  use: 'Use {category}',
  remove: 'Remove from selection',

  // {n} is how many entries are given their category.
  apply: 'Apply {n}',
  notAll: "Couldn't categorize {n} of {total}. Try again.",
} as const

export type AutoCategorizeMessages = typeof EN
export const AUTO_CATEGORIZE = /* @__PURE__ */ defineCopy('i18n:auto-categorize', EN)
