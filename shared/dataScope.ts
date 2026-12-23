/**
 * Shared data-scope types and helpers for category exclusion from calculations.
 *
 * Categories marked `exclude_from_totals = 1` stay out of income/expense KPIs, charts, and
 * reports by default while leaving account balances and net worth untouched. Passing
 * `?include_excluded=1` (or `true`) temporarily includes them in a view without modifying the
 * category settings.
 */
import { compareText } from './i18n/format';

export interface ExcludedCategorySummary {
  id: number;
  name: string;
  type: string;
  income: number;
  expense: number;
  total: number;
  count: number;
}

export interface DataScopeSummary {
  /** True when the response was computed with `?include_excluded=1`. */
  includeExcluded: boolean;
  /** Categories marked `exclude_from_totals` in the selected profiles, with their period sums. */
  excludedCategories: ExcludedCategorySummary[];
  /** Sum of income in excluded categories over the response's period. */
  excludedIncome: number;
  /** Sum of expenses in excluded categories over the response's period. */
  excludedExpense: number;
  /** Total excluded transactions in the response's period. */
  excludedCount: number;
}

/** Parse `?include_excluded=` query parameter consistently across Worker and local-first. */
export function parseIncludeExcluded(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

/** Whether a category row is flagged as excluded from totals. */
export function isExcludedCategory(
  cat: { exclude_from_totals?: unknown } | null | undefined
): boolean {
  return Boolean(cat?.exclude_from_totals);
}

/**
 * Whether a category holds loans: its rows are money lent to or borrowed from people, which the
 * People page's ledger tracks. Such a category is always excluded from totals as well
 * (categorySchema.ts keeps `exclude_from_totals` on while `holds_loans` is, and every write path
 * stores both), so `countedInTotals` already leaves its rows out of income and spending.
 */
export function isLoanCategory(cat: { holds_loans?: unknown } | null | undefined): boolean {
  return Boolean(cat?.holds_loans);
}

/** A category as the totals read it: its id and its flag, as either runtime stores them. */
export interface TotalsCategory {
  id?: unknown;
  exclude_from_totals?: unknown;
}

/** The ids of the categories excluded from totals. */
export function excludedCategoryIds(cats: readonly TotalsCategory[]): Set<number> {
  const ids = new Set<number>();
  for (const cat of cats) {
    const id = Number(cat.id);
    if (Number.isInteger(id) && isExcludedCategory(cat)) ids.add(id);
  }
  return ids;
}

/**
 * The rows that count in totals: those filed under no category, or under one not in
 * `excludedIds`. All of them when `includeExcluded` is true.
 */
export function filterExcludedTransactions<T extends { category_id?: number | null }>(
  txns: readonly T[],
  excludedIds: ReadonlySet<number>,
  includeExcluded: boolean
): T[] {
  if (includeExcluded || excludedIds.size === 0) return [...txns];
  return txns.filter(
    (t) => t.category_id === null || t.category_id === undefined || !excludedIds.has(t.category_id)
  );
}

/**
 * The entries that count in income and spending, as the Dashboard and Spending totals count them:
 * none filed under a category excluded from totals. Every loan category is one, so money lent to
 * or borrowed from people is never income or spending. The Worker applies the same rule in SQL
 * (`excludeCategorySql`); this is the local-first Dashboard's filter, and what the badges, the
 * advice, the year in review, the prints and the circles sum their money over. Counts of entries
 * (tracked months, the volume badges) read every entry, these included.
 */
export function countedInTotals<T extends { category_id?: number | null }>(
  entries: readonly T[],
  categories: readonly TotalsCategory[]
): T[] {
  return filterExcludedTransactions(entries, excludedCategoryIds(categories), false);
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Build a `DataScopeSummary` from raw per-category aggregates.
 * Returns `undefined` when no categories are marked excluded AND `includeExcluded` is false,
 * keeping API payloads unchanged for profiles that do not use category exclusions.
 */
export function buildDataScopeSummary(
  categories: readonly {
    id: number;
    name: string;
    type: string;
    income?: number;
    expense?: number;
    count?: number;
  }[],
  includeExcluded: boolean
): DataScopeSummary | undefined {
  if (categories.length === 0 && !includeExcluded) return undefined;

  let excludedIncome = 0;
  let excludedExpense = 0;
  let excludedCount = 0;

  const excludedCategories: ExcludedCategorySummary[] = categories
    .map((c) => {
      const income = round2(c.income ?? 0);
      const expense = round2(c.expense ?? 0);
      const total = round2(income + expense);
      const count = c.count ?? 0;
      excludedIncome += income;
      excludedExpense += expense;
      excludedCount += count;
      return {
        id: c.id,
        name: c.name,
        type: c.type,
        income,
        expense,
        total,
        count,
      };
    })
    .sort((a, b) => b.total - a.total || compareText(a.name, b.name));

  return {
    includeExcluded,
    excludedCategories,
    excludedIncome: round2(excludedIncome),
    excludedExpense: round2(excludedExpense),
    excludedCount,
  };
}
