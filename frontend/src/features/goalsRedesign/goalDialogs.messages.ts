/** Adding a savings goal, changing one, and adding money to one (GoalDialog.tsx, AddFundsDialog.tsx). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add savings goal',
  edit: 'Edit savings goal',
  close: 'Close savings goal dialog',
  submit: 'Add',
  adding: 'Adding…',
  name: 'Goal name',
  target: 'Target amount',
  monthly: 'Monthly contribution',
  // Worked out from the amounts typed. {month} is "August 2028".
  reached: 'At this pace you reach it in {month}.',
  reachedLate: 'At this pace you reach it in {month}, after the target date.',
  date: 'Target date',
  category: 'Linked category',
  // Behind its "i". {day} is "3 Dec 2026".
  counts:
    'Every entry in the category from {day} on counts toward the goal. With none, you add the money yourself.',
  // A line of its own, with "of €5,000.00" at its end.
  saved: '{amount} saved',
  ofTarget: 'of {amount}',
  // The small sheet "Add funds" on a goal's card opens. {name} is the goal's.
  addTo: 'Add to {name}',
  closeAdd: 'Close add funds dialog',
  amount: 'Amount to add',
  // A button that fills in what is still missing. {amount} is "€6,000".
  rest: 'The rest, {amount}',
} as const

export type GoalDialogsMessages = typeof EN
export const GOAL_DIALOGS = /* @__PURE__ */ defineCopy('i18n:goalDialogs', EN)
