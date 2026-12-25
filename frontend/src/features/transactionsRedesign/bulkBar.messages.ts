/** The bar under the list while entries are selected (BulkBar.tsx), and its menu. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  region: 'Selected transactions',
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  clear: 'Clear the selection',
  category: 'Category',
  tag: 'Tag',
  /** The three dots, for a screen reader. */
  more: 'More for the selected transactions',
  type: 'Change type',
  loanPayment: 'This is a loan payment',
  /** Between people, in Who owes whom: not a payment to a bank. */
  lent: 'Lent or borrowed',
  reconcile: 'Mark as reconciled',
  delete: 'Delete',
} as const

export type BulkBarMessages = typeof EN
export const BULK = /* @__PURE__ */ defineCopy('i18n:bulk-bar', EN)
