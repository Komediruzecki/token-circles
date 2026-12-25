/** What setting a budget says (budgetForm.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  // {month} is "December 2026", {amount} "€250.00".
  set: 'Set the {name} budget for {month} to {amount}.',
  // Its category is gone from the list, and with it its name.
  setUnnamed: 'Set the budget for {month} to {amount}.',
  rolls: '{name}: what is left of its budget is carried over.',
  rollsNot: '{name}: what is left of its budget is not carried over.',
  failure: "Couldn't save the budget. Try again.",
} as const

export type BudgetFormMessages = typeof EN
export const BUDGET_FORM = /* @__PURE__ */ defineCopy('i18n:budgetForm', EN)
