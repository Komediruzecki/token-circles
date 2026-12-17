/**
 * Local-first IndexedDB helpers for category `exclude_from_totals` filtering and `dataScope`.
 * Mirrors `worker/src/category-exclusion.ts` using the shared `shared/dataScope.ts` builder.
 */
import {
  buildDataScopeSummary,
  isExcludedCategory,
  parseIncludeExcluded,
} from '../../../../../shared/dataScope'
import { getAmount } from './helpers'
import type { DataScopeSummary } from '../../../../../shared/dataScope'

// The filter lives in shared/dataScope.ts, so the badges, the prints and the circles count
// income and spending by the same rule as the Dashboard.
export { excludedCategoryIds, filterExcludedTransactions } from '../../../../../shared/dataScope'

export interface LocalCategoryLike {
  id: number
  name: string
  type: string
  exclude_from_totals?: boolean | number | null
}

export interface LocalTxnLike {
  type?: string
  category_id?: number | null
  amount?: number
  amount_local?: number | null
}

export function includeExcludedFromQuery(query: URLSearchParams): boolean {
  return parseIncludeExcluded(query.get('include_excluded'))
}

export function computeLocalDataScope(
  cats: readonly LocalCategoryLike[],
  periodTxns: readonly LocalTxnLike[],
  includeExcluded: boolean,
  typeFilter?: 'income' | 'expense'
): DataScopeSummary | undefined {
  const excludedCats = cats.filter((c) => isExcludedCategory(c))
  if (excludedCats.length === 0) {
    return includeExcluded ? buildDataScopeSummary([], true) : undefined
  }

  const byId = new Map<
    number,
    { id: number; name: string; type: string; income: number; expense: number; count: number }
  >()
  for (const cat of excludedCats) {
    byId.set(cat.id, {
      id: cat.id,
      name: cat.name,
      type: cat.type,
      income: 0,
      expense: 0,
      count: 0,
    })
  }

  for (const t of periodTxns) {
    if (t.category_id === null || t.category_id === undefined) continue
    const entry = byId.get(t.category_id)
    if (!entry) continue
    if (typeFilter && t.type !== typeFilter) continue
    if (t.type !== 'income' && t.type !== 'expense') continue
    const amt = getAmount(t as unknown as Record<string, unknown>)
    if (t.type === 'income') entry.income += amt
    else if (t.type === 'expense') entry.expense += amt
    entry.count++
  }

  return buildDataScopeSummary([...byId.values()], includeExcluded)
}
