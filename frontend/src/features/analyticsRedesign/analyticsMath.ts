/**
 * The Analytics redesign page's figures, as pure functions: year totals, kept, savings rate, the
 * change against the previous year, ranked categories and their share, quarters, income sources,
 * heatmap days, the cash-flow diagram's sinks and layout, and the request shapes the page builds.
 *
 * No Solid, no API, no DOM: AnalyticsRedesign.tsx wraps each in a createMemo, and the unit tests in
 * __tests__/analyticsMath.test.ts pin the numbers.
 *
 * Currency: every amount here is a bare number. The Worker sums COALESCE(amount_local, amount), so
 * the rows arrive already in the base currency (or, for a row with no conversion, in its own), and
 * the page formats every figure with the base currency. Nothing here reads or converts a currency.
 */
import { monthsSpanned } from '../../../../shared/dateWindow'
import { MONTH_NAMES_SHORT } from '../../utils/period'
import type { HeatDay } from '../../components/charts'

export interface MonthlyStatsRow {
  month: string
  income: number
  expense: number
}

export interface CategoryTrendsRow {
  category: string
  category_name?: string
  color?: string
  data: number[]
}

export interface YearMonthPoint {
  index: number
  label: string
  /** The month and its year, for a tooltip or a label that stands alone: "Mar 2025". */
  title?: string
  ym: string
  income: number
  expense: number
  kept: number
}

export interface RankedAmount {
  name: string
  amount: number
}

export interface QuarterSummary {
  label: string
  income: number
  expense: number
  kept: number
  rate: number
}

export interface YearTotals {
  income: number
  expenses: number
  kept: number
  /** Percent of income kept; 0 when there is no positive income. */
  savingsRate: number
}

/** The savings target the KPI strip and the quarterly bars measure against, in percent. */
export const SAVINGS_TARGET_PCT = 20

/** The years the stepper offers: the years with data plus the selected one, ascending. */
export function availableYearList(rawYears: readonly number[], selectedYear: number): number[] {
  const set = new Set<number>([...rawYears, selectedYear])
  return [...set].sort((a, b) => a - b)
}

/**
 * How many months of /api/stats/monthly to ask for so the window reaches back to January of the
 * year before `year` (the previous-year comparison needs it). Never fewer than 24.
 */
export function monthsToRequest(year: number, now: Date): number {
  const monthsNeeded = (now.getFullYear() - (year - 1)) * 12 + now.getMonth() + 1
  return Math.max(24, monthsNeeded)
}

/** The query-string tail shared by every analytics request: '' or '&include_excluded=1&tagId=N'. */
export function analyticsQuerySuffix(includeExcluded: boolean, tagId: number | null): string {
  const parts: string[] = []
  if (includeExcluded) parts.push('include_excluded=1')
  if (tagId !== null) parts.push(`tagId=${tagId}`)
  return parts.length > 0 ? `&${parts.join('&')}` : ''
}

/**
 * The selected year's twelve months, January first. A month with no row is zero. When the API
 * returns two rows for one month, the later one wins.
 */
export function buildYearMonths(
  rows: readonly MonthlyStatsRow[],
  year: number,
  labels: readonly string[] = MONTH_NAMES_SHORT
): YearMonthPoint[] {
  const byYm = new Map<string, MonthlyStatsRow>()
  for (const r of rows) byYm.set(r.month.slice(0, 7), r)
  return labels.map((label, i) => {
    const ym = `${year}-${String(i + 1).padStart(2, '0')}`
    const hit = byYm.get(ym)
    const income = hit?.income ?? 0
    const expense = hit?.expense ?? 0
    return { index: i, label, ym, income, expense, kept: income - expense }
  })
}

/** What the previous year kept, or null when the API has no row for any of its months. */
export function previousYearKept(rows: readonly MonthlyStatsRow[], year: number): number | null {
  const prevY = year - 1
  const prev = rows.filter((r) => r.month.startsWith(`${prevY}-`))
  if (prev.length === 0) return null
  return prev.reduce((sum, r) => sum + ((r.income ?? 0) - (r.expense ?? 0)), 0)
}

/** Percent of income kept. 0 when income is zero or negative, so the strip never shows NaN. */
export function savingsRatePct(income: number, kept: number): number {
  return income > 0 ? (kept / income) * 100 : 0
}

/** Income, expenses, kept and savings rate for the twelve months. */
export function yearTotals(months: readonly YearMonthPoint[]): YearTotals {
  const income = months.reduce((s, m) => s + m.income, 0)
  const expenses = months.reduce((s, m) => s + m.expense, 0)
  const kept = income - expenses
  return { income, expenses, kept, savingsRate: savingsRatePct(income, kept) }
}

/** This year's kept minus last year's, or null when there is nothing to compare with. */
export function keptVsPreviousYear(kept: number, prevKept: number | null): number | null {
  return prevKept === null ? null : kept - prevKept
}

/** A figure spread evenly over twelve months (the KPI strip's "/ mo avg"). */
export function monthlyAverage(annual: number): number {
  return annual / 12
}

/** Whether the year's savings rate meets the target. */
export function meetsSavingsTarget(ratePct: number): boolean {
  return ratePct >= SAVINGS_TARGET_PCT
}

/**
 * Category datasets summed over the year, largest first. Categories whose year nets to zero or
 * below (refunds outweighing spending) are left out. `fallbackName` names a dataset with neither a
 * category_name nor a category.
 */
export function rankCategoryTotals(
  datasets: readonly CategoryTrendsRow[],
  fallbackName: string
): RankedAmount[] {
  return datasets
    .map((ds) => ({
      name: ds.category_name || ds.category || fallbackName,
      amount: ds.data.reduce((s, v) => s + (v || 0), 0),
    }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount)
}

/** The expense categories for "Where it went", largest first. */
export function topExpenseCategories(datasets: readonly CategoryTrendsRow[]): RankedAmount[] {
  return rankCategoryTotals(datasets, 'Uncategorized')
}

/**
 * The share of the year's expenses the given categories make up, as a whole percent capped at
 * 100. 0 when expenses are zero or negative.
 */
export function categoryShareOfExpensesPct(
  categories: readonly RankedAmount[],
  totalExpenses: number
): number {
  if (totalExpenses <= 0) return 0
  const sum = categories.reduce((s, c) => s + c.amount, 0)
  return Math.min(100, Math.round((sum / totalExpenses) * 100))
}

/**
 * Up to four income sources for the cash-flow diagram. With no positive income category it falls
 * back to one "Total income" source, and to none when income is not positive either.
 */
export function incomeSourceList(
  datasets: readonly CategoryTrendsRow[],
  totalIncome: number
): RankedAmount[] {
  const rows = rankCategoryTotals(datasets, 'Income')
  if (rows.length > 0) return rows.slice(0, 4)
  if (totalIncome > 0) return [{ name: 'Total income', amount: totalIncome }]
  return []
}

/** Whether the selected year has anything to show at all. */
export function hasAnyYearData(input: {
  totalIncome: number
  totalExpenses: number
  categoryCount: number
  heatmapDayCount: number
}): boolean {
  return (
    input.totalIncome > 0 ||
    input.totalExpenses > 0 ||
    input.categoryCount > 0 ||
    input.heatmapDayCount > 0
  )
}

/** The heatmap's day map as HeatGrid days. A missing or null amount is zero. */
export function heatDaysFromDates(dates: Readonly<Record<string, number>> | undefined): HeatDay[] {
  return Object.entries(dates ?? {}).map(([date, amount]) => ({ date, amount: amount || 0 }))
}

/** Four quarters of three months each, with income, expense, kept and savings rate. */
export function buildQuarters(months: readonly YearMonthPoint[], year: number): QuarterSummary[] {
  return [0, 1, 2, 3].map((q) => {
    const slice = months.slice(q * 3, q * 3 + 3)
    const income = slice.reduce((s, m) => s + m.income, 0)
    const expense = slice.reduce((s, m) => s + m.expense, 0)
    const kept = income - expense
    return { label: `Q${q + 1} ${year}`, income, expense, kept, rate: savingsRatePct(income, kept) }
  })
}

/**
 * The quarterly bar's fill width in percent. The track spans 0 to 40% savings (so the 20% target
 * sits in the middle); a negative rate shows the 2% stub, above 40% the bar is full.
 */
export function quarterBarWidthPct(ratePct: number): number {
  return Math.max(2, Math.min(100, (Math.max(0, ratePct) / 40) * 100))
}

export interface FlowSink {
  name: string
  amount: number
  kept: boolean
}

/**
 * The cash-flow diagram's right column: the top categories, then "Other spending" (expenses the
 * top categories do not cover), then "Kept (savings)". Other and kept are left out at zero or below,
 * so a deficit year shows no kept sink.
 */
export function buildFlowSinks(
  topCategories: readonly RankedAmount[],
  totalExpenses: number,
  totalKept: number
): FlowSink[] {
  const topExpSum = topCategories.reduce((s, c) => s + c.amount, 0)
  const otherExp = Math.max(0, totalExpenses - topExpSum)
  const kept = Math.max(0, totalKept)
  return [
    ...topCategories.map((c) => ({ name: c.name, amount: c.amount, kept: false })),
    ...(otherExp > 0 ? [{ name: 'Other spending', amount: otherExp, kept: false }] : []),
    ...(kept > 0 ? [{ name: 'Kept (savings)', amount: kept, kept: true }] : []),
  ]
}

export interface FlowLayout {
  W: number
  H: number
  leftX: number
  midX: number
  rightX: number
  nodeW: number
  midY: number
  midH: number
  srcNodes: (RankedAmount & { y: number; h: number })[]
  sinkNodes: (FlowSink & { y: number; h: number })[]
  leftLinks: (RankedAmount & { y: number; h: number; d: string; xPct: number; yPct: number })[]
  rightLinks: (FlowSink & { y: number; h: number; d: string; xPct: number; yPct: number })[]
}

/** The three-column SVG cash-flow diagram: source nodes, sink nodes and the ribbons between. */
export function buildFlowLayout(input: {
  totalIncome: number
  incomeSources: readonly RankedAmount[]
  sinks: readonly FlowSink[]
}): FlowLayout {
  const W = 920
  const H = 264
  const leftX = 160
  const midX = 400
  const rightX = 660
  const nodeW = 14
  const topPad = 24
  const usableH = H - 42
  const gap = 8

  const total = Math.max(1, input.totalIncome)
  const srcs = input.incomeSources
  const sinks = input.sinks
  const sinkTotal = Math.max(
    1,
    sinks.reduce((s, x) => s + x.amount, 0)
  )
  const srcAvail = Math.max(24, usableH - gap * Math.max(0, srcs.length - 1))
  const sinkAvail = Math.max(24, usableH - gap * Math.max(0, sinks.length - 1))

  let sy = topPad
  const srcNodes = srcs.map((s) => {
    const h = Math.max(16, (s.amount / total) * srcAvail)
    const node = { ...s, y: sy, h }
    sy += h + gap
    return node
  })

  let ky = topPad
  const sinkNodes = sinks.map((s) => {
    const h = Math.max(14, (s.amount / sinkTotal) * sinkAvail)
    const node = { ...s, y: ky, h }
    ky += h + gap
    return node
  })

  const midH = Math.min(
    usableH,
    Math.max(
      24,
      sinkNodes.reduce((s, n) => s + n.h, 0)
    )
  )
  const midY = topPad + (usableH - midH) / 2

  const ribbon = (x0: number, y0: number, h0: number, x1: number, y1: number, h1: number) => {
    const mx = (x0 + x1) / 2
    return `M${x0} ${y0.toFixed(1)} C${mx} ${y0.toFixed(1)} ${mx} ${y1.toFixed(1)} ${x1} ${y1.toFixed(1)} L${x1} ${(y1 + h1).toFixed(1)} C${mx} ${(y1 + h1).toFixed(1)} ${mx} ${(y0 + h0).toFixed(1)} ${x0} ${(y0 + h0).toFixed(1)} Z`
  }

  let inY = midY
  const leftLinks = srcNodes.map((s) => {
    const mh = (s.amount / total) * midH
    const d = ribbon(leftX + nodeW, s.y, s.h, midX, inY, mh)
    const cy = (s.y + s.h / 2 + inY + mh / 2) / 2
    inY += mh
    return { ...s, d, xPct: ((leftX + midX) / 2 / W) * 100, yPct: (cy / H) * 100 }
  })

  let outY = midY
  const rightLinks = sinkNodes.map((s) => {
    const mh = (s.amount / sinkTotal) * midH
    const d = ribbon(midX + nodeW, outY, mh, rightX, s.y, s.h)
    const cy = (s.y + s.h / 2 + outY + mh / 2) / 2
    outY += mh
    return { ...s, d, xPct: ((midX + rightX) / 2 / W) * 100, yPct: (cy / H) * 100 }
  })

  return {
    W,
    H,
    leftX,
    midX,
    rightX,
    nodeW,
    midY,
    midH,
    srcNodes,
    sinkNodes,
    leftLinks,
    rightLinks,
  }
}

export type DayDrillDownPlan = { kind: 'totals-only' } | { kind: 'fetch'; path: string }

/**
 * What clicking a heatmap day does: on a Totals only profile it fetches nothing, and the day's
 * dialog says why with TotalsOnlyNote; otherwise it asks for that day's expense entries (25 at
 * most), filtered by the tag when set.
 */
export function planDayDrillDown(
  date: string,
  tagId: number | null,
  totalsOnly: boolean
): DayDrillDownPlan {
  if (totalsOnly) return { kind: 'totals-only' }
  const tagQ = tagId !== null ? `&tag=${tagId}` : ''
  return {
    kind: 'fetch',
    path: `/api/transactions?startDate=${date}&endDate=${date}&type=expense${tagQ}&limit=25`,
  }
}

/** Removes a trailing ".00" or ",00" from a formatted amount: "$1,234.00" becomes "$1,234". */
export function stripZeroCents(formatted: string): string {
  return formatted.replace(/[.,]00(?=\D*$)/, '')
}

// ── A period of any shape ──────────────────────────────────────────────────────
// Analytics shows the period picked: a year, a month or a custom range. Its figures cover the
// period's days (`figures`); its monthly charts draw the months chartWindow() gives (`chart`): the
// year, the twelve months up to a month, or a range's months (its last twelve when longer).

/** A window of days, YYYY-MM-DD to YYYY-MM-DD. */
export interface DayWindow {
  from: string
  to: string
}

/** One point per month the window spans, from monthly rows (a month with no row is zero). */
export function buildWindowMonths(
  rows: readonly MonthlyStatsRow[],
  window: DayWindow,
  labels: readonly string[] = MONTH_NAMES_SHORT
): YearMonthPoint[] {
  const byYm = new Map<string, MonthlyStatsRow>()
  for (const r of rows) byYm.set(r.month.slice(0, 7), r)
  return monthsSpanned(window.from, window.to).map((ym, index) => {
    const hit = byYm.get(ym)
    const income = hit?.income ?? 0
    const expense = hit?.expense ?? 0
    const label = labels[Number(ym.slice(5, 7)) - 1] ?? ym
    return {
      index,
      label,
      title: `${label} ${ym.slice(0, 4)}`,
      ym,
      income,
      expense,
      kept: income - expense,
    }
  })
}

/**
 * Calendar quarters of the months drawn, in order. A quarter the months only partly cover names
 * the ones they do: "Q1 2025 (Mar)", "Q3 2025 (Jul–Aug)". A whole year gives Q1 to Q4 as before.
 */
export function buildWindowQuarters(months: readonly YearMonthPoint[]): QuarterSummary[] {
  const groups: { key: string; year: string; q: number; months: YearMonthPoint[] }[] = []
  for (const m of months) {
    const year = m.ym.slice(0, 4)
    const q = Math.floor((Number(m.ym.slice(5, 7)) - 1) / 3) + 1
    const key = `${year}-${q}`
    const last = groups[groups.length - 1]
    if (last?.key === key) last.months.push(m)
    else groups.push({ key, year, q, months: [m] })
  }
  return groups.map((g) => {
    const income = g.months.reduce((s, m) => s + m.income, 0)
    const expense = g.months.reduce((s, m) => s + m.expense, 0)
    const kept = income - expense
    const first = g.months[0]!.label
    const last = g.months[g.months.length - 1]!.label
    const part = g.months.length === 3 ? '' : first === last ? ` (${first})` : ` (${first}–${last})`
    return {
      label: `Q${g.q} ${g.year}${part}`,
      income,
      expense,
      kept,
      rate: savingsRatePct(income, kept),
    }
  })
}

/** The amount per month over `months` months, or the amount itself for one month or none. */
export function perMonth(total: number, months: number): number {
  return months > 1 ? total / months : total
}

/**
 * The days of the period the figures count: up to today while it runs, as the Dashboard counts a
 * running month (shared/periodComparison.ts `current`), else all of them. A period not begun keeps
 * its days. The monthly totals stopped at today (monthlyFetchWindow) and spending by category, its
 * trace and the Transactions they open did not, so a row dated later this month was in the
 * categories and not in the totals beside them.
 */
export function countedWindow(figures: DayWindow, today: string): DayWindow {
  return figures.from <= today && figures.to > today ? { from: figures.from, to: today } : figures
}

/**
 * The window to ask monthly stats for: both windows, ending today at the latest. A period not
 * begun is asked for whole, as countedWindow counts it: the rows already entered for it.
 */
export function monthlyFetchWindow(figures: DayWindow, chart: DayWindow, today: string): DayWindow {
  const from = figures.from < chart.from ? figures.from : chart.from
  const end = figures.to > chart.to ? figures.to : chart.to
  if (figures.from > today) return { from, to: end }
  const to = end > today ? (today < from ? from : today) : end
  return { from, to }
}
