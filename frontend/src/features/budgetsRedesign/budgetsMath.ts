/**
 * The figures on the redesigned Budgets page, as pure functions: no Solid, no API, no DOM.
 * BudgetsRedesign.tsx wraps each in a createMemo; __tests__/budgetsMath.test.ts pins them.
 *
 * Amounts are plain numbers in the profile's base currency. The rows carry no currency of their
 * own, so the page adds them as they come and formats every total in the local currency
 * (`wholeMoney` takes the formatter, so the currency is the caller's choice).
 *
 * Where a draft limit is being typed, `allocOf(row)` is the live limit (see `effectiveAllocated`);
 * functions that take it use it in place of `row.allocated`.
 */
import { forecastSpending } from '../../../../shared/budgetForecast'
import { formatDate } from '../../../../shared/dateFormat'
import { parseDecimalInput } from '../../core/decimalInput'
import { MONTH_NAMES_SHORT } from '../../utils/period'
import type { CategoryBills } from '../../../../shared/billsDue'
import type { BudgetImprovement, ZeroBasedAllocation } from '../../types/models'

export type AllocFilter = 'all' | 'near' | 'unbudgeted'

export interface CategoryAllocation {
  budget_id: number | null
  category_id: number
  /**
   * The profile that owns the category and its budget: a household view lists every selected
   * profile's, and a change to one goes to that profile. Null when the answer does not say.
   */
  profile_id: number | null
  category_name: string
  category_color: string
  category_icon: string | null
  allocated: number
  spent: number
  remaining_budget: number
  percent_used: number
  status: 'ok' | 'warning' | 'over'
  can_allocate: boolean
  is_budgeted: boolean
  rollover_enabled: boolean
}

/** One row as `/api/budgets/zero-based` sends it, with the fields only some answers carry. */
export type RawAllocation = Partial<ZeroBasedAllocation> &
  Pick<ZeroBasedAllocation, 'category_id' | 'category_name'> & {
    budget_id?: number | null
    profile_id?: number | null
    category_icon?: string | null
    can_allocate?: boolean
    is_budgeted?: boolean
    rollover_enabled?: boolean
  }

/** The limit a row uses for its figures: the saved one, or the draft being typed. */
export type AllocOf = (row: CategoryAllocation) => number

/**
 * Each category's bills this month (shared/billsDue.ts `billsByCategory`): what is still due and
 * what they have been paid. Empty for a month other than this one, and while bills are loading.
 */
export type BillsOfCategory = ReadonlyMap<number, CategoryBills>

const NO_BILLS: BillsOfCategory = new Map()

/**
 * Whether the row is done for the month: its bills are paid, none is left, and nothing else was
 * spent (shared/budgetForecast.ts `settled`). Rent paid on its bill is; a category with spending
 * no bill explains is not, whatever its name. Names decided it: housing, rent or mortgage.
 */
export function isSettled(row: CategoryAllocation, bills: BillsOfCategory = NO_BILLS): boolean {
  return forecastSpending({
    spent: row.spent,
    bills: bills.get(row.category_id),
    day: 1,
    daysInMonth: 1,
  }).settled
}

/** A server row as the page uses it: limit, spending, what is left, share used and status. */
export function toCategoryAllocation(item: RawAllocation): CategoryAllocation {
  const allocated = item.amount || item.allocated || 0
  const spent = item.spent || 0
  const remaining = allocated - spent
  const pct = allocated > 0 ? Math.round((spent / allocated) * 100) : 0
  return {
    budget_id: item.budget_id ?? null,
    category_id: item.category_id,
    profile_id: typeof item.profile_id === 'number' ? item.profile_id : null,
    category_name: item.category_name,
    category_color: item.category_color || '',
    category_icon: item.category_icon ?? null,
    allocated,
    spent,
    remaining_budget: remaining,
    percent_used: item.percent_used ?? pct,
    status: item.status || (pct > 100 ? 'over' : pct >= 90 ? 'warning' : 'ok'),
    can_allocate: item.can_allocate ?? true,
    is_budgeted: item.is_budgeted ?? allocated > 0,
    rollover_enabled: Boolean(item.rollover_enabled),
  }
}

/** The rows of a zero-based answer, which names its list `allocations` or `categories`. */
export function allocationList(
  res: { allocations?: RawAllocation[]; categories?: RawAllocation[] } | null | undefined
): CategoryAllocation[] {
  return (res?.allocations || res?.categories || []).map(toCategoryAllocation)
}

/**
 * The live limit for a row while a draft is typed: the draft when it parses as zero or more, the
 * saved limit otherwise (empty, unreadable or negative text).
 */
export function effectiveAllocated(row: CategoryAllocation, draft: string | undefined): number {
  if (draft === undefined) return row.allocated
  const parsed = parseDecimalInput(draft.trim())
  if (parsed === null || parsed < 0) return row.allocated
  return parsed
}

/** At 80% of its saved limit or past it. Reads the saved limit so typing never hides a row. */
export function isNearOrOver(row: CategoryAllocation): boolean {
  return row.allocated > 0 && row.spent / row.allocated >= 0.8
}

export function isUnbudgeted(row: CategoryAllocation): boolean {
  return row.allocated <= 0
}

/** The table's rows for a search text and a filter chip. */
export function filterAllocations(
  rows: readonly CategoryAllocation[],
  query: string,
  filter: AllocFilter
): CategoryAllocation[] {
  const q = query.trim().toLowerCase()
  return rows.filter((row) => {
    if (q && !row.category_name.toLowerCase().includes(q)) return false
    if (filter === 'near') return isNearOrOver(row)
    if (filter === 'unbudgeted') return isUnbudgeted(row)
    return true
  })
}

/**
 * Rows with a limit or with spending: those with a limit first, then by spending, largest first.
 * A row with neither, or with no limit and spending of zero or less, is left out.
 */
export function budgetedRows(
  rows: readonly CategoryAllocation[],
  allocOf: AllocOf
): CategoryAllocation[] {
  return rows
    .filter((r) => allocOf(r) > 0 || r.spent > 0)
    .sort((a, b) => {
      const aHas = allocOf(a) > 0 ? 1 : 0
      const bHas = allocOf(b) > 0 ? 1 : 0
      if (aHas !== bHas) return bHas - aHas
      return b.spent - a.spent
    })
}

/** The largest spending among `rows`, and never under 1, so it can divide. */
export function maxSpend(rows: readonly CategoryAllocation[]): number {
  return Math.max(1, ...rows.map((r) => r.spent))
}

export interface MonthParts {
  year: number
  mon: number
  daysInMonth: number
  /** The day the pace is measured at: today in the current month, the last day of a past one, 1 of a future one. */
  day: number
  monthShort: string
  prevShort: string
  /** The month before, 'YYYY-MM'. */
  prevYm: string
  prevLong: string
}

/** Calendar facts for `month` ('YYYY-MM') seen on `today` ('YYYY-MM-DD'). */
export function monthParts(month: string, today: string): MonthParts {
  const [y, m] = month.split('-').map(Number)
  const year = y || Number(today.slice(0, 4))
  const mon = m || Number(today.slice(5, 7))
  const daysInMonth = new Date(year, mon, 0).getDate()
  const todayYm = today.slice(0, 7)
  let day = daysInMonth
  if (month === todayYm) day = Number(today.slice(8, 10))
  else if (month > todayYm) day = 1
  const prevDate = new Date(year, mon - 2, 1)
  const prevShort = MONTH_NAMES_SHORT[prevDate.getMonth()] ?? 'Prev'
  const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
  return {
    year,
    mon,
    daysInMonth,
    day: Math.max(1, Math.min(daysInMonth, day)),
    monthShort: MONTH_NAMES_SHORT[mon - 1] ?? '',
    prevShort,
    prevYm,
    prevLong: formatDate(prevYm, 'monthLong'),
  }
}

export interface BudgetTotals {
  income: number
  allocated: number
  spent: number
  /** Allocated minus spent; negative when over. */
  remaining: number
  /** Income minus allocated; negative when the limits add up to more than the income. */
  unallocated: number
  hasAnyBudget: boolean
}

/** The KPI strip: income, the limits and the spending added up, and what is left of each. */
export function budgetTotals(
  rows: readonly CategoryAllocation[],
  allocOf: AllocOf,
  income: number | undefined
): BudgetTotals {
  const inc = income ?? 0
  const allocated = rows.reduce((s, r) => s + allocOf(r), 0)
  const spent = rows.reduce((s, r) => s + r.spent, 0)
  return {
    income: inc,
    allocated,
    spent,
    remaining: allocated - spent,
    unallocated: inc - allocated,
    hasAnyBudget: allocated > 0,
  }
}

/** Days after the pace day; 0 on the last day. */
export function daysLeft(parts: Pick<MonthParts, 'daysInMonth' | 'day'>): number {
  return Math.max(0, parts.daysInMonth - parts.day)
}

/** What is left per remaining day; 0 when nothing is left or no day is. */
export function perDay(remaining: number, days: number): number {
  return remaining > 0 && days > 0 ? remaining / days : 0
}

/**
 * The one category the page flags (one warm touch): the most used of those over their limit, or
 * at 80% or more of it. One its bills have settled (isSettled) is flagged only once over. With
 * `bills` null there is no pace to judge by, a month that is over or bills that could not be
 * read, and only a category over its limit is flagged.
 */
export function warmCategoryId(
  rows: readonly CategoryAllocation[],
  allocOf: AllocOf,
  bills: BillsOfCategory | null = NO_BILLS
): number | null {
  let bestId: number | null = null
  let bestRatio = 0
  for (const r of rows) {
    const alloc = allocOf(r)
    if (alloc <= 0) continue
    const ratio = r.spent / alloc
    const isUrgent = ratio > 1 || (bills !== null && !isSettled(r, bills) && ratio >= 0.8)
    if (isUrgent && ratio > bestRatio) {
      bestRatio = ratio
      bestId = r.category_id
    }
  }
  return bestId
}

/** The sentence over "Spending vs budget". `rows` are the budgeted rows. */
export function paceLead(
  rows: readonly CategoryAllocation[],
  allocOf: AllocOf,
  opts: {
    hasAnyBudget: boolean
    monthLabel: string
    money: (amount: number) => string
    /** Null with no pace to judge by (warmCategoryId). */
    bills?: BillsOfCategory | null
  }
): string {
  if (!opts.hasAnyBudget) {
    return `No monthly limits set for ${opts.monthLabel} yet; showing top spending categories.`
  }
  const allWithin =
    opts.bills === null
      ? 'No budgeted category is over its monthly limit.'
      : 'Every budgeted category is comfortably within its monthly limit.'
  const wid = warmCategoryId(rows, allocOf, opts.bills)
  if (wid === null) return allWithin
  const row = rows.find((r) => r.category_id === wid)
  if (!row) return allWithin
  const alloc = allocOf(row)
  if (row.spent > alloc) {
    return `${row.category_name} is ${opts.money(row.spent - alloc)} over its monthly limit.`
  }
  const budgetedCount = rows.filter((r) => allocOf(r) > 0).length
  const others = Math.max(0, budgetedCount - 1)
  return others > 0
    ? `${row.category_name} is near its monthly limit; ${others} other ${others === 1 ? 'category is' : 'categories are'} on pace.`
    : `${row.category_name} is near its monthly limit.`
}

export interface OrbitStats {
  alloc: number
  spent: number
  rem: number
  hasLimits: boolean
  /** Spent as a share of the limits, rounded; 0 with no limits, and 0 in a net-refund month. */
  pct: number
  isOver: boolean
  /** Refunds outweigh spending this month, so spent is below zero. */
  isRefund: boolean
  /** The share for a label: "25%", or "Net refund". */
  usedLabel: string
  /** The share in a sentence: "25% spent", or "a net refund". */
  spentPhrase: string
  /** Length of the ring's filled arc, clamped to the ring. */
  dashLen: number
  topText: string
  subText: string
}

/** The Budget Orbit's ring and its two lines of text. */
export function orbitStats(
  alloc: number,
  spent: number,
  circumference: number,
  money: (amount: number) => string
): OrbitStats {
  const rem = alloc - spent
  const hasLimits = alloc > 0
  const ratio = hasLimits ? spent / alloc : 0
  const clamped = Math.min(1, Math.max(0, ratio))
  // A month whose refunds outweigh its spending is a refund, not a negative share of the budget.
  const isRefund = spent < 0
  const pct = isRefund ? 0 : Math.round(ratio * 100)
  const isOver = hasLimits && rem < 0
  return {
    alloc,
    spent,
    rem,
    hasLimits,
    pct,
    isOver,
    isRefund,
    usedLabel: isRefund ? 'Net refund' : `${pct}%`,
    spentPhrase: isRefund ? 'a net refund' : `${pct}% spent`,
    dashLen: circumference * clamped,
    topText: !hasLimits ? money(spent) : isOver ? `${money(Math.abs(rem))} over` : money(rem),
    subText: !hasLimits
      ? 'spent · no limits set'
      : isOver
        ? `${money(spent)} of ${money(alloc)}`
        : isRefund
          ? `remaining of ${money(alloc)}, after ${money(-spent)} refunded`
          : `remaining of ${money(alloc)}`,
  }
}

export interface AdherencePoint {
  label: string
  fullLabel: string
  pct: number
}

/**
 * Up to the last six months of adherence, oldest first, as whole percentages. With no history
 * the chart shows the current month alone, at `fallback.pct`.
 */
export function adherenceSeries(
  improvements: readonly BudgetImprovement[],
  fallback: { label: string; pct: number }
): AdherencePoint[] {
  if (improvements.length > 0) {
    const sliced = [...improvements].sort((a, b) => a.month.localeCompare(b.month)).slice(-6)
    return sliced.map((row) => ({
      label:
        sliced.length === 1
          ? formatDate(row.month, 'month')
          : (formatDate(row.month, 'month').split(' ')[0] ?? row.month),
      fullLabel: formatDate(row.month, 'monthLong'),
      pct: Math.round(row.adherence_pct ?? 0),
    }))
  }
  return [{ label: fallback.label, fullLabel: fallback.label, pct: fallback.pct }]
}

/** Top of the adherence chart's scale: 120%, or 10 points above the highest month. */
export function adherenceYMax(points: readonly Pick<AdherencePoint, 'pct'>[]): number {
  return Math.max(120, ...points.map((p) => p.pct + 10))
}

export interface ForecastRow extends CategoryAllocation {
  /**
   * Spending projected to month end (shared/budgetForecast.ts): spent so far, the category's
   * bills still due, and the pace of the rest over the days left.
   */
  projected: number
  hasLimit: boolean
  /** Limit minus projection; negative when the projection is over. 0 with no limit. */
  diff: number
  /** Bar width, 0 to 100: projection against the limit, or against the largest projection. */
  pct: number
}

/**
 * The month-end forecast: up to six budgeted rows (rows with spending but no limit only when no
 * row has a limit), each projected from its spending so far and its bills.
 */
export function forecastRows(
  rows: readonly CategoryAllocation[],
  allocOf: AllocOf,
  day: number,
  daysInMonth: number,
  bills: BillsOfCategory = NO_BILLS
): ForecastRow[] {
  const budgeted = rows.filter((r) => allocOf(r) > 0)
  const source = budgeted.length > 0 ? budgeted.slice(0, 6) : rows.slice(0, 6)
  const projectedList = source.map((r) => {
    const { projected } = forecastSpending({
      spent: r.spent,
      bills: bills.get(r.category_id),
      day,
      daysInMonth,
    })
    return { ...r, allocated: allocOf(r), projected: Math.round(projected * 100) / 100 }
  })
  const maxProj = Math.max(1, ...projectedList.map((r) => r.projected))
  return projectedList.map((r) => {
    const hasLimit = r.allocated > 0
    const diff = hasLimit ? Math.round((r.allocated - r.projected) * 100) / 100 : 0
    // Clamped at 0 as well as 100, like the pace and table bars: a net refund projects below
    // zero, and a negative width is invalid CSS, which left the fill at its full auto width.
    const share = hasLimit ? r.projected / Math.max(1, r.allocated) : r.projected / maxProj
    const pct = Math.min(100, Math.max(0, Math.round(share * 100)))
    return { ...r, hasLimit, diff, pct }
  })
}

/** Where today's guide line sits across the month, 0 to 100. */
export function todayGuidePct(day: number, daysInMonth: number): number {
  return Math.min(100, Math.max(0, (day / Math.max(1, daysInMonth)) * 100))
}

/** A "Spending vs budget" bar, 0 to 100: against the limit, or against `maxSpent` with none. */
export function paceBarPct(spent: number, alloc: number, maxSpent: number): number {
  const ratio = alloc > 0 ? spent / alloc : spent / maxSpent
  return Math.min(100, Math.max(0, Math.round(ratio * 100)))
}

export interface RowUsage {
  /** Limit minus spent. */
  rem: number
  /** Share of the limit used, rounded; 0 with no limit. Not clamped. */
  pct: number
  /** `pct` clamped to 0 to 100, for the bar. */
  barPct: number
  isOver: boolean
}

/** A table row's figures from its live limit and its spending. */
export function rowUsage(alloc: number, spent: number): RowUsage {
  const rem = alloc - spent
  const pct = alloc > 0 ? Math.round((spent / alloc) * 100) : 0
  return { rem, pct, barPct: Math.min(100, Math.max(0, pct)), isOver: alloc > 0 && rem < 0 }
}

/**
 * Money in whole units: rounded, formatted by `format`, with a trailing ".00" or ",00" dropped.
 * Math.round takes halves up, so -2.5 is -2.
 */
export function wholeMoney(amount: number, format: (amount: number) => string): string {
  return format(Math.round(amount)).replace(/[.,]00(?=\D*$)/, '')
}
