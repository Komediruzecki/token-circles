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

export function excludedCategoryIds(cats: readonly LocalCategoryLike[]): Set<number> {
  const ids = new Set<number>()
  for (const cat of cats) {
    if (isExcludedCategory(cat)) ids.add(cat.id)
  }
  return ids
}

export function filterExcludedTransactions<T extends { category_id?: number | null }>(
  txns: readonly T[],
  excludedIds: ReadonlySet<number>,
  includeExcluded: boolean
): T[] {
  if (includeExcluded || excludedIds.size === 0) return [...txns]
  return txns.filter(
    (t) => t.category_id === null || t.category_id === undefined || !excludedIds.has(t.category_id)
  )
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
