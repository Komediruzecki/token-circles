/** Goals: its section lines, and the sentence over the chart of what comes (goalsMath.ts). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  yourGoals: 'Your goals',
  lookingAhead: 'Looking ahead',

  allReached: 'Every goal in this profile has reached its target amount.',
  noPace: 'No monthly pace set yet. Showing an illustrative 24-month path.',
  /** {goals} is one or two of the next: "Laptop reaches €2,000 in Jun 2027". */
  pace: 'At {amount} a month, {goals}.',
  reaches: '{goal} reaches {amount} in {month}',
} as const

export type GoalsMessages = typeof EN
export const GOALS = /* @__PURE__ */ defineCopy('i18n:goals', EN)
