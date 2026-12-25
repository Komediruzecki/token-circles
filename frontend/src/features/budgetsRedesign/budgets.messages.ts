/** Budgets: its section lines. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  thisMonth: 'This month',
  byCategory: 'By category',
} as const

export type BudgetsMessages = typeof EN
export const BUDGETS = /* @__PURE__ */ defineCopy('i18n:budgets', EN)
