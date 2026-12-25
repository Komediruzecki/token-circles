/** Entries without a category, each with the one to give it (AutoCategorizeModal.tsx). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  title: 'Auto-categorize',
  count: plural({ one: '{n} entry without a category', other: '{n} entries without a category' }),
  useAll: plural({ one: 'Use the suggestion', other: 'Use all {n} suggestions' }),
  loading: 'Loading the entries…',
  notLoaded: "Couldn't load the entries",
  nothingLeft: 'Every entry has a category',
  done: 'Done',

  // One entry.
  use: 'Use {category}: {name}',
  categoryOf: 'Category: {name}',
  /** What stands in the field until a category is picked. */
  category: 'Category',
  fromTo: '{from} → {to}',

  apply: 'Apply',
  applySome: 'Apply {n}',
  applying: 'Applying…',
  someFailed: "Couldn't categorize {failed} of {n}. Try again.",
} as const

export type AutoCategorizeMessages = typeof EN
export const AUTO_CATEGORIZE = /* @__PURE__ */ defineCopy('i18n:auto-categorize', EN)
