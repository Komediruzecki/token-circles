/** How saving a recurring transaction went (recurringForm.ts). One stored without a description has no name. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  saved: 'Saved your changes to "{name}".',
  savedUnnamed: 'Saved your changes to the recurring transaction.',
  added: 'Added "{name}" to your recurring transactions.',
  failure: "Couldn't save the recurring transaction. Try again.",
} as const

export type RecurringFormMessages = typeof EN
export const RECURRING_FORM = /* @__PURE__ */ defineCopy('i18n:recurringForm', EN)
