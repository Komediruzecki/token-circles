import { formatDate } from '../../../shared/dateFormat'
import { BUDGET_NOTICES } from './budgetNotices.messages'

/**
 * What the Budgets page says after "Copy last month". The copy leaves every budget the month
 * already has as it is, so the toast says how many of last month's budgets it copied and how many
 * categories already had one (POST /api/budgets/duplicate-last answers both).
 */
export interface CopyLastMonthAnswer {
  /** false when there was nothing to copy, with `message` saying why. */
  ok?: boolean
  message?: string
  /** Budgets copied into the month. */
  count?: number
  /** Last month's categories that already had a budget in the month, which were left as they are. */
  already_budgeted?: number
}

/** "April 2026" for `2026-04`, or for a month `offset` months from it. */
function monthLabel(month: string, offset = 0): string {
  const [year, mon] = month.split('-').map(Number)
  return formatDate(new Date(year, mon - 1 + offset, 1), 'monthLong')
}

/** The toast for a copy into `month` (`YYYY-MM`, the month the page shows). */
export function copyLastMonthToast(
  answer: CopyLastMonthAnswer,
  month: string
): { message: string; type: 'success' | 'info' } {
  if (answer.ok === false && answer.message) return { message: answer.message, type: 'info' }
  const months = { before: monthLabel(month, -1), month: monthLabel(month) }
  const copied = answer.count ?? 0
  const kept = answer.already_budgeted ?? 0
  if (copied === 0) return { message: BUDGET_NOTICES.noneCopied(months), type: 'info' }
  if (kept === 0) return { message: BUDGET_NOTICES.copied(copied, months), type: 'success' }
  const some = BUDGET_NOTICES.copiedSome(copied + kept, { copied, ...months })
  return { message: `${some} ${BUDGET_NOTICES.others(kept, months)}`, type: 'success' }
}
