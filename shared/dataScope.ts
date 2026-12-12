/**
 * Shared data-scope types and helpers for category exclusion from calculations.
 *
 * Categories marked `exclude_from_totals = 1` stay out of income/expense KPIs, charts, and
 * reports by default while leaving account balances and net worth untouched. Passing
 * `?include_excluded=1` (or `true`) temporarily includes them in a view without modifying the
 * category settings.
 */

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
  cat: { exclude_from_totals?: boolean | number | null } | null | undefined
): boolean {
  return Boolean(cat?.exclude_from_totals);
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
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  return {
    includeExcluded,
    excludedCategories,
    excludedIncome: round2(excludedIncome),
    excludedExpense: round2(excludedExpense),
    excludedCount,
  };
}
