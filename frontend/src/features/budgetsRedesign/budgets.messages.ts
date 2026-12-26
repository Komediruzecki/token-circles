/** Budgets: its section lines, and what its two charts say of the month (budgetsMath.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  thisMonth: 'This month',
  byCategory: 'By category',

  // Over the bars: how the month goes.
  noLimitsYet: 'No monthly limits set for {month} yet; showing top spending categories.',
  noneOver: 'No budgeted category is over its monthly limit.',
  allWithin: 'Every budgeted category is comfortably within its monthly limit.',
  isOver: '{category} is {amount} over its monthly limit.',
  isNear: '{category} is near its monthly limit.',
  isNearOthers: plural({
    one: '{category} is near its monthly limit; {n} other category is on pace.',
    other: '{category} is near its monthly limit; {n} other categories are on pace.',
  }),

  // In the ring: what is left or over, and of what.
  over: '{amount} over',
  noLimits: 'spent · no limits set',
  spentOf: '{spent} of {limit}',
  remaining: 'remaining of {limit}',
  /** More came back than went out. */
  remainingAfter: 'remaining of {limit}, after {refund} refunded',
  refund: 'Net refund',
  // The same share in a sentence, after the ring's two lines.
  aRefund: 'a net refund',
  spentShare: '{percent} spent',
} as const

export type BudgetsMessages = typeof EN
export const BUDGETS = /* @__PURE__ */ defineCopy('i18n:budgets', EN)
