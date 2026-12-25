/** Setting a category's budget for a month (BudgetDialog.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Set a budget',
  close: 'Close budget dialog',
  category: 'Category',
  limit: 'Monthly limit',
  // Two buttons under the limit. {amount} is "€50".
  less: '{amount} less',
  more: '{amount} more',
  rollover: 'Carry over what is left',
  // A line of its own, with the month at its end: "€120.00 spent".
  spent: '{amount} spent',
  month: 'Month',
} as const

export type BudgetDialogMessages = typeof EN
export const BUDGET_DIALOG = /* @__PURE__ */ defineCopy('i18n:budgetDialog', EN)
