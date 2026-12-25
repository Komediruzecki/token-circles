/** Bills: its section lines, and the words on its wheel. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  thisMonth: 'This month',
  everyPayment: 'Every payment',
  wheel:
    'Each circle is a category, as large as what it costs a month. Turn the wheel or tap a circle to see its bills.',
  categoryColors: 'Category colors',
  colorsDone: 'Done',
  // Why a circle takes no color.
  severalCategories: 'Several categories',
  noCategory: 'No category yet',
  notYours: 'Shared with you',
  /** The button that looks through the transactions for subscriptions. */
  scan: 'Scan',
  /** The button that opens the list of known services to pick from. */
  catalog: 'Catalog',
} as const

export type BillsMessages = typeof EN
export const BILLS = /* @__PURE__ */ defineCopy('i18n:bills', EN)
