/**
 * What the Budgets page says after its month-wide actions, from the runtimes' answers.
 *
 * "From last month's spending" fills only the categories the month has no budget for (both
 * runtimes, POST /api/budgets/from-expenses), so it says how many it set and how many already had
 * a budget and kept it.
 */

import { BUDGET_NOTICES } from './budgetNotices.messages'

/** The answer of POST /api/budgets/from-expenses. */
export interface FromSpendingAnswer {
  ok: boolean
  /** Budgets set: the categories with spending last month and no budget this month. */
  count?: number
  /** Categories with spending last month that already had a budget, left as they were. */
  already_budgeted?: number
  message?: string
}

export interface PageToast {
  text: string
  kind: 'success' | 'info'
}

/**
 * The toast for "From last month's spending". `lastMonth` is the month read ("March 2026") and
 * `month` the one set ("April 2026").
 */
export function fromSpendingToast(
  answer: FromSpendingAnswer,
  lastMonth: string,
  month: string
): PageToast {
  const before = lastMonth
  if (!answer.ok) return { text: BUDGET_NOTICES.noSpending({ before }), kind: 'info' }
  const set = answer.count ?? 0
  const kept = answer.already_budgeted ?? 0
  if (set === 0) return { text: BUDGET_NOTICES.allSet({ before, month }), kind: 'info' }
  const done = BUDGET_NOTICES.set(set, { before, month })
  return {
    text: kept === 0 ? done : `${done} ${BUDGET_NOTICES.kept(kept)}`,
    kind: 'success',
  }
}
