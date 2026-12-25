/** What saving a savings goal says, and adding money to one (goalForm.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  added: 'Added "{name}" to your goals.',
  saved: 'Saved your changes to "{name}".',
  failure: "Couldn't save the goal. Try again.",
  // {amount} is "€50.00".
  funded: 'Added {amount} to "{name}".',
  fundsFailure: "Couldn't add the money to the goal. Try again.",
} as const

export type GoalFormMessages = typeof EN
export const GOAL_FORM = /* @__PURE__ */ defineCopy('i18n:goalForm', EN)
