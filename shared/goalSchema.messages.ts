/**
 * Why a savings goal or a contribution to one is refused, in both runtimes (goalSchema.ts): a form shows
 * it under the field, a summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the goal a name.',
  // GOAL_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  target: 'Enter the amount you want to save.',
  targetNumber: 'Enter the target as a number, like 5000.',
  targetPositive: 'Enter a target more than zero.',
  cents: 'Use at most two decimal places, like 250.50.',
  amountMax: 'Enter an amount below one trillion.',
  current: 'Enter what you have saved as a number of zero or more, like 250.00.',
  monthly: 'Enter the monthly amount as a number of zero or more, like 200, or leave it blank.',
  deadline: 'Enter a real date, written like 2026-12-31, or leave it blank.',
  category: 'Choose a category from the list, or leave it blank.',
  trackingStart: 'Enter a real date, written like 2026-03-01, or leave it blank.',
  notes: 'Write the notes as text.',
  contribution: 'Enter the amount to add.',
  contributionNumber: 'Enter the amount as a number, like 50.00.',
  contributionPositive: 'Enter an amount more than zero.',
} as const;

export type GoalSchemaMessages = typeof EN;
export const GOAL_MESSAGES = /* @__PURE__ */ defineCopy('i18n:goal-schema', EN);
