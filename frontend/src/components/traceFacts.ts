/** What a figure on the Dashboard or in Analytics was counted with, for its drawer (TraceDrawer.tsx). */
import { formatPercent } from '../../../shared/i18n/format'
import { TRACE } from './TraceDrawer.messages'
import type { DataScopeSummary } from '../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { TraceFact } from './TraceDrawer'

/** A part's share of its figure: "48.2%". */
export const shareText = (part: number, whole: number): string =>
  formatPercent((part / whole) * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Whether the figure is one category's, or that of the entries without one. */
export const isOfOneCategory = (filter: TransactionFilterParams | undefined): boolean =>
  Boolean(filter?.uncategorised) ||
  filter?.category !== undefined ||
  filter?.categoryId !== undefined

/**
 * The page's tag, and the categories that stay out of totals: left out of the figure, or in it while
 * the page counts them. One category's figure leaves no other out, so it does not name them. Two
 * profiles' categories of one name are named once.
 */
export function scopeFacts(
  filter: TransactionFilterParams | undefined,
  tagName: string | undefined,
  scope: DataScopeSummary | undefined
): TraceFact[] {
  const facts: TraceFact[] = []
  if (tagName !== undefined) facts.push({ label: TRACE.tag, value: `#${tagName}` })
  const outside = scope?.excludedCategories ?? []
  if (outside.length > 0 && !isOfOneCategory(filter)) {
    facts.push({
      label: scope?.includeExcluded ? TRACE.alsoCounted : TRACE.notCounted,
      value: [...new Set(outside.map((category) => category.name))].join(', '),
    })
  }
  return facts
}
