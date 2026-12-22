/**
 * Redesigned Analytics page.
 *
 * Matches the locked Round-2 spec:
 * - Transparent resting header -> sticky top fade on scroll (title, year stepper, Overview /
 *   Trends / Flow & Heatmap segmented pills, tag filter + DataScopeInfo).
 * - Unified 4-cell flat KPI strip (Income, Expenses, Kept with YoY delta, Savings rate).
 * - Overview: straight-segment dual-line Income vs Expenses + stacked RankedBars Where it went
 *   + full-width monochrome azure HeatGrid with day drill-down modal.
 * - Trends: zero-baseline Monthly net kept BarChart + Quarterly savings rate (20% target guide)
 *   + Quarterly cash-flow summary hairline table.
 * - Flow & Heatmap: tokenized 3-column SVG Cash Flow diagram + full-year HeatGrid.
 * - Zero Chart.js or D3 imports; full TraceDrawer, setHashParam, and TotalsOnlyNote support.
 *
 * Every figure and chart follows the period picked, as the Dashboard does (#840): a year, a month or
 * a custom range. The figures (KPI strip, Where it went, Cash flow, and the drawers they open) cover
 * the period's days. The monthly charts draw chartWindow's months: the year, the twelve months up to
 * a month, or a range's months (its last twelve when longer). The heatmap can only draw a year, so
 * it draws the year of the month monthIn picks and says so. Analytics used to follow only a year or
 * a month's year: a custom range left it on whatever year it showed before.
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { monthsSpanned } from '../../../../shared/dateWindow'
import { comparedLabel, periodComparison } from '../../../../shared/periodComparison'
import { parseTagIdParam } from '../../../../shared/tagFilter'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { getCategorySvg } from '../../components/CategoryIcon'
import {
  BarChart,
  chartBoxClass,
  chartBoxFrameClass,
  ChartFrame,
  ChartTooltip,
  createChartBox,
  formatAxisAmount,
  HeatGrid,
  layoutLabels,
  niceScale,
  RankedBars,
  scaleX,
  scaleY,
  textWidth,
} from '../../components/charts'
import DataScopeInfo from '../../components/DataScopeInfo'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import TraceDrawer from '../../components/TraceDrawer'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { api, apiHouseholdGet, formatCurrency, getLocalCurrency, listRows } from '../../core/api'
import { householdProfileIds } from '../../core/apiProfileScope'
import { getProfileVersion, setPage, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { setHashParam } from '../../core/hashRoute'
import { describeFailure, withinTime } from '../../core/loadFailure'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import {
  chartWindow,
  label as periodLabel,
  localToday,
  MONTH_NAMES,
  MONTH_NAMES_SHORT,
  monthIn,
  monthSpanLabel,
  periodsEqual,
  shift,
  toRange,
} from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import {
  analyticsQuerySuffix,
  availableYearList,
  buildFlowLayout,
  buildFlowSinks,
  buildWindowMonths,
  buildWindowQuarters,
  categoryShareOfExpensesPct,
  countedWindow,
  hasAnyYearData,
  heatDaysFromDates,
  incomeSourceList,
  keptVsPreviousYear,
  meetsSavingsTarget,
  monthlyFetchWindow,
  perMonth,
  planDayDrillDown,
  quarterBarWidthPct,
  SAVINGS_TARGET_PCT,
  stripZeroCents,
  topExpenseCategories,
  yearTotals,
} from './analyticsMath'
import styles from './AnalyticsRedesign.module.css'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { HeatDay, RankedBarItem, TooltipEntry } from '../../components/charts'
import type { CalcTrace } from '../../components/TraceDrawer'
import type { Transaction } from '../../types/models'
import type { CategoryTrendsRow, MonthlyStatsRow, YearMonthPoint } from './analyticsMath'

type AnalyticsTab = 'overview' | 'trends' | 'flow'

interface CategoryTrendsResponse {
  labels: string[]
  datasets: CategoryTrendsRow[]
  dataScope?: DataScopeSummary
}

interface HeatmapResponse {
  dates: Record<string, number>
  dataScope?: DataScopeSummary
}

const ANALYTICS_TABS: readonly { id: AnalyticsTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'trends', label: 'Trends' },
  { id: 'flow', label: 'Flow & Heatmap' },
]

const wholeMoney = (amount: number) =>
  stripZeroCents(formatCurrency(Math.round(amount), getLocalCurrency()))

function readHashTagId(): number | null {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  if (q < 0 || raw.slice(0, q) !== 'analytics') return null
  const params = new URLSearchParams(raw.slice(q + 1))
  return parseTagIdParam(params.get('tag') ?? params.get('tagId'))
}

export default function AnalyticsRedesign() {
  const state = useAppState()
  const { period, setPeriod } = usePeriod()
  let headerRef: HTMLElement | undefined
  const stuck = useStickyHeader(() => headerRef, stickyPeriodBar)
  const tabRefs: Partial<Record<AnalyticsTab, HTMLButtonElement>> = {}

  const [tab, setTab] = createSignal<AnalyticsTab>('overview')

  // Keep the matching Analytics tab open for the active guided tour step.
  createEffect(() => {
    if (!spotlightActive()) return
    const sel = tourSteps()[spotlightStep()]?.targetSelector
    if (
      (sel === '[data-tour="analytics-trends"]' || sel === '[data-tour="analytics-heatmap"]') &&
      tab() !== 'overview'
    ) {
      setTab('overview')
    } else if (sel === '[data-tour="analytics-sankey"]' && tab() !== 'flow') {
      setTab('flow')
    }
  })
  // The period's days, for the figures; the months the monthly charts draw (chartWindow, as the
  // Dashboard's Overview bars); the year the heatmap draws and the year stepper steps from.
  const figuresWindow = createMemo(() => toRange(period()))
  /** The days the figures count: to today while the period runs (countedWindow). */
  const counted = createMemo(() => countedWindow(figuresWindow(), localToday()))
  /** The info panels' scope: the period, and the day it is counted to while it runs. */
  const countedScope = (): string[] =>
    counted().to === figuresWindow().to
      ? [periodText()]
      : [periodText(), `Up to ${formatDate(counted().to)}`]
  const chartMonths = createMemo(() => chartWindow(period()))
  const isYear = () => period().mode === 'year'
  const periodText = () => periodLabel(period())
  const chartText = () => (isYear() ? String(period().year) : monthSpanLabel(chartMonths()))
  const selectedYear = createMemo(() => monthIn(period()).year)
  /** The period before, to compare kept with: the year, month or range before. None for All time. */
  const previousPeriod = createMemo(() => {
    const p = period()
    const prev = shift(p, -1)
    return periodsEqual(prev, p) ? null : prev
  })
  /**
   * A month or a year is compared as the Dashboard compares it (shared/periodComparison.ts): while
   * it runs, with the same days of the one before, where Kept set the month so far against all of
   * the month before. Not started, it is compared with nothing. A range keeps the range before.
   */
  const comparison = createMemo(() => {
    const p = period()
    if (p.mode !== 'month' && p.mode !== 'year') return undefined
    return periodComparison(p.mode, toRange(p), localToday())
  })
  const previousRange = createMemo(() => {
    const c = comparison()
    if (c !== undefined) return c?.previous ?? null
    const prev = previousPeriod()
    return prev ? toRange(prev) : null
  })
  const [selectedMonth, setSelectedMonth] = createSignal<number>(0)
  const [includeExcluded, setIncludeExcluded] = createSignal(false)
  const [selectedTagId, setSelectedTagId] = createSignal<number | null>(readHashTagId())
  const [trace, setTrace] = createSignal<CalcTrace | null>(null)
  const [lineHover, setLineHover] = createSignal<number | null>(null)
  const [flowHover, setFlowHover] = createSignal<{
    title: string
    entries: TooltipEntry[]
    xPercent: number
    yPercent: number
  } | null>(null)

  // Heatmap day drill-down modal state
  const [dayModalDate, setDayModalDate] = createSignal<string | null>(null)
  useSheetViewport(() => dayModalDate() !== null)
  const [dayRows, setDayRows] = createSignal<Transaction[]>([])
  const [dayLoading, setDayLoading] = createSignal(false)
  const [dayNote, setDayNote] = createSignal<string | null>(null)

  // The month to inspect on the income and expenses chart: the month picked, else this month, else
  // the last month drawn.
  createEffect(() => {
    const p = period()
    const months = monthsSpanned(chartMonths().from, chartMonths().to)
    const want =
      p.mode === 'month'
        ? `${p.year}-${String((p.month ?? 0) + 1).padStart(2, '0')}`
        : localToday().slice(0, 7)
    const at = months.indexOf(want)
    setSelectedMonth(at >= 0 ? at : Math.max(0, months.length - 1))
  })

  createEffect(() => {
    void chartText()
    void tab()
    setLineHover(null)
    setFlowHover(null)
  })

  // Sync tag filter with URL hash (#analytics?period=...&tag=...) preserving sibling params
  const syncTagHash = (id: number | null) => {
    setHashParam('analytics', 'tagId', null)
    setHashParam('analytics', 'tag', id === null ? null : String(id))
  }
  const onHashChange = () => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== 'analytics') {
      setTrace(null)
      return
    }
    const fromHash = readHashTagId()
    if (fromHash !== null) setSelectedTagId(fromHash)
    syncTagHash(selectedTagId())
  }
  window.addEventListener('hashchange', onHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', onHashChange)
  })
  createEffect(() => {
    syncTagHash(selectedTagId())
  })

  const selectedProfileNames = createMemo(() => {
    void getProfileVersion()
    const ids = householdProfileIds()
    return ids
      .map((id) => state.profiles.find((p) => p.id === id)?.name)
      .filter((name): name is string => Boolean(name))
  })

  const [tags] = createResource(
    gatedSource('analytics', () => [state.profileVersion, entityVersion('tags')] as const),
    async () => {
      try {
        return await api.getTags()
      } catch {
        return []
      }
    }
  )

  createEffect(() => {
    const id = selectedTagId()
    const list = tags.latest
    if (id !== null && !tags.loading && list && !list.some((t) => t.id === id)) {
      setSelectedTagId(null)
    }
  })

  const [yearsData] = createResource(
    gatedSource(
      'analytics',
      () => [state.profileVersion, entityVersion('analytics'), selectedTagId()] as const
    ),
    async () => {
      try {
        const res = await api.getTransactionYears(selectedTagId())
        return res.years
      } catch {
        return []
      }
    }
  )

  const [monthlyRes, { refetch: refetchMonthly }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      window: monthlyFetchWindow(figuresWindow(), chartMonths(), localToday()),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ window, inc, tagId }) => {
      const suffix = analyticsQuerySuffix(inc, tagId)
      const data = await withinTime(
        apiHouseholdGet<MonthlyStatsRow[]>(
          `/api/stats/monthly?from=${window.from}&to=${window.to}${suffix}`
        )
      )
      return Array.isArray(data) ? data : []
    }
  )

  // The period before, for Kept's comparison. A failure only drops the comparison.
  const [previousRes] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      prev: previousRange(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ prev, inc, tagId }) => {
      if (!prev) return null
      try {
        const data = await withinTime(
          apiHouseholdGet<MonthlyStatsRow[]>(
            `/api/stats/monthly?from=${prev.from}&to=${prev.to}${analyticsQuerySuffix(inc, tagId)}`
          )
        )
        return Array.isArray(data) ? data : null
      } catch {
        return null
      }
    }
  )

  const [expenseCatsRes, { refetch: refetchExpenseCats }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      window: counted(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ window, inc, tagId }) => {
      const suffix = analyticsQuerySuffix(inc, tagId)
      return withinTime(
        apiHouseholdGet<CategoryTrendsResponse>(
          `/api/analytics/category-trends?type=expense&from=${window.from}&to=${window.to}${suffix}`
        )
      )
    }
  )

  const [incomeCatsRes, { refetch: refetchIncomeCats }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      window: counted(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ window, inc, tagId }) => {
      const suffix = analyticsQuerySuffix(inc, tagId)
      return withinTime(
        apiHouseholdGet<CategoryTrendsResponse>(
          `/api/analytics/category-trends?type=income&from=${window.from}&to=${window.to}${suffix}`
        )
      )
    }
  )

  const [heatmapRes, { refetch: refetchHeatmap }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      year: selectedYear(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ year, inc, tagId }) => {
      const suffix = analyticsQuerySuffix(inc, tagId)
      return withinTime(
        apiHouseholdGet<HeatmapResponse>(
          `/api/analytics/daily-heatmap?year=${year}&type=expense${suffix}`
        )
      )
    }
  )

  const monthlyRows = (): MonthlyStatsRow[] =>
    monthlyRes.state === 'errored' || monthlyRes.error ? [] : (monthlyRes.latest ?? [])
  const expenseCatsData = (): CategoryTrendsResponse | undefined =>
    expenseCatsRes.state === 'errored' || expenseCatsRes.error ? undefined : expenseCatsRes.latest
  const incomeCatsData = (): CategoryTrendsResponse | undefined =>
    incomeCatsRes.state === 'errored' || incomeCatsRes.error ? undefined : incomeCatsRes.latest
  const heatmapData = (): HeatmapResponse | undefined =>
    heatmapRes.state === 'errored' || heatmapRes.error ? undefined : heatmapRes.latest
  const hasVisibleError = () =>
    Boolean(
      monthlyRes.error ||
      expenseCatsRes.error ||
      heatmapRes.error ||
      (tab() === 'flow' && incomeCatsRes.error)
    )

  createEffect(() => {
    if (!monthlyRes.loading && !expenseCatsRes.loading) {
      signalPageReady('analytics')
    }
  })

  const availableYears = createMemo(() => availableYearList(yearsData.latest ?? [], selectedYear()))

  // The year before or after the one shown. From a month or a range, the year of the month it
  // opens on is the one shown (selectedYear), so the arrows leave it for the years either side.
  const yearBeside = (delta: -1 | 1): number | undefined => {
    const yrs = availableYears()
    const at = selectedYear()
    return delta < 0 ? [...yrs].reverse().find((y) => y < at) : yrs.find((y) => y > at)
  }
  const canStepPrev = () => yearBeside(-1) !== undefined
  const canStepNext = () => yearBeside(1) !== undefined

  const stepYear = (delta: -1 | 1) => {
    const next = yearBeside(delta)
    if (next !== undefined) setPeriod({ mode: 'year', year: next })
  }

  const activeTag = createMemo(() => {
    const tid = selectedTagId()
    if (tid === null) return null
    return (tags.latest ?? []).find((t) => t.id === tid) ?? null
  })

  // The months the monthly charts draw, and the months of the period's days.
  const yearMonths = createMemo<YearMonthPoint[]>(() =>
    buildWindowMonths(monthlyRows(), chartMonths())
  )
  const figureMonths = createMemo<YearMonthPoint[]>(() =>
    buildWindowMonths(monthlyRows(), figuresWindow())
  )
  /**
   * The months to average over: twelve for a year, as before; otherwise the period's months up to
   * this one, from the first with an entry (All time starts in 1970).
   */
  const avgMonths = createMemo(() => {
    if (isYear()) return 12
    const now = localToday().slice(0, 7)
    const months = figureMonths().filter((m) => m.ym <= now)
    const first = months.findIndex((m) => m.income !== 0 || m.expense !== 0)
    return first < 0 ? months.length : months.length - first
  })
  const perMonthOf = (total: number) => perMonth(total, avgMonths())
  /** Under an amount: its monthly average, or the period's name when it is one month. */
  const averageNote = (total: number) =>
    avgMonths() > 1 ? `${wholeMoney(perMonthOf(total))} / mo avg` : periodText()

  const prevYearKept = createMemo<number | null>(() => {
    const rows = previousRes.latest
    if (!rows || rows.length === 0) return null
    return rows.reduce((sum, r) => sum + ((r.income ?? 0) - (r.expense ?? 0)), 0)
  })
  /** What Kept is compared with: "2024", "Feb 2025", or the range before. */
  const previousText = () => {
    const c = comparison()
    if (c) return comparedLabel(period().mode === 'year' ? 'year' : 'month', c, true)
    const prev = previousPeriod()
    if (!prev) return ''
    if (prev.mode === 'year') return String(prev.year)
    if (prev.mode === 'month') return `${MONTH_NAMES_SHORT[prev.month ?? 0]} ${prev.year}`
    return prev.preset === 'custom' ? 'the period before' : periodLabel(prev)
  }

  const totals = createMemo(() => yearTotals(figureMonths()))
  const totalIncome = () => totals().income
  const totalExpenses = () => totals().expenses
  const totalKept = () => totals().kept
  const savingsRate = () => totals().savingsRate
  const vsPrevYear = createMemo(() => keptVsPreviousYear(totalKept(), prevYearKept()))

  const topCategories = createMemo(() => topExpenseCategories(expenseCatsData()?.datasets ?? []))

  const hasYearData = createMemo(() =>
    hasAnyYearData({
      totalIncome: totalIncome(),
      totalExpenses: totalExpenses(),
      categoryCount: topCategories().length,
      heatmapDayCount: Object.keys(heatmapData()?.dates ?? {}).length,
    })
  )

  const topFiveCategories = createMemo(() => topCategories().slice(0, 5))
  const topFiveSharePct = createMemo(() =>
    categoryShareOfExpensesPct(topFiveCategories(), totalExpenses())
  )

  const rankedCategoryItems = createMemo<RankedBarItem[]>(() =>
    topFiveCategories().map((cat) => ({
      id: cat.name,
      label: cat.name,
      amount: cat.amount,
      icon: getCategorySvg(cat.name, 16),
    }))
  )

  const heatDays = createMemo<HeatDay[]>(() => heatDaysFromDates(heatmapData()?.dates))

  const quarters = createMemo(() => buildWindowQuarters(yearMonths()))

  const incomeSources = createMemo(() =>
    incomeSourceList(incomeCatsData()?.datasets ?? [], totalIncome())
  )

  const dataScope = createMemo(
    () => expenseCatsData()?.dataScope ?? heatmapData()?.dataScope ?? undefined
  )

  // Trace drawer helpers
  const openMetricTrace = (metric: 'income' | 'expense' | 'kept' | 'rate') => {
    const { from, to } = counted()
    const when = periodText()
    const yearly = isYear()
    const inc = totalIncome()
    const exp = totalExpenses()
    const kept = totalKept()
    const rate = savingsRate()
    const tagId = selectedTagId()
    const average = (total: number) =>
      avgMonths() > 1 ? [{ label: 'Monthly average', value: wholeMoney(perMonthOf(total)) }] : []
    const map: Record<typeof metric, CalcTrace> = {
      income: {
        title: `Income (${when})`,
        subtitle: formatCurrency(inc, getLocalCurrency()),
        formula: yearly
          ? 'Sum of income transactions across all 12 months'
          : `Sum of income transactions in ${when}`,
        inputs: [
          {
            label: yearly ? 'Annual income' : 'Income',
            value: formatCurrency(inc, getLocalCurrency()),
          },
          ...average(inc),
        ],
        scope: countedScope(),
        breakdown: figureMonths()
          .filter((m) => m.income > 0)
          .map((m) => ({ label: m.title ?? m.label, value: wholeMoney(m.income) })),
        filter: { type: 'income', from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      expense: {
        title: `Expenses (${when})`,
        subtitle: formatCurrency(exp, getLocalCurrency()),
        formula: yearly
          ? 'Sum of expense transactions across all 12 months'
          : `Sum of expense transactions in ${when}`,
        inputs: [
          {
            label: yearly ? 'Annual expenses' : 'Expenses',
            value: formatCurrency(exp, getLocalCurrency()),
          },
          ...average(exp),
        ],
        scope: countedScope(),
        breakdown: topCategories()
          .slice(0, 8)
          .map((c) => ({ label: c.name, value: wholeMoney(c.amount) })),
        filter: { type: 'expense', from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      kept: {
        title: `Kept (${when})`,
        subtitle: formatCurrency(kept, getLocalCurrency()),
        formula: yearly ? 'Annual income minus annual expenses' : 'Income minus expenses',
        inputs: [
          { label: 'Income', value: wholeMoney(inc) },
          { label: 'Expenses', value: wholeMoney(exp) },
        ],
        scope: countedScope(),
        breakdown: [
          { label: 'Income', value: wholeMoney(inc) },
          { label: 'Expenses', value: `-${wholeMoney(exp)}` },
        ],
        filter: { from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      rate: {
        title: `Savings rate (${when})`,
        subtitle: `${rate.toFixed(1)}%`,
        formula: yearly
          ? '(Annual income - Annual expenses) / Annual income'
          : '(Income - Expenses) / Income',
        inputs: [
          { label: 'Kept', value: wholeMoney(kept) },
          { label: 'Income', value: wholeMoney(inc) },
        ],
        scope: countedScope(),
        filter: { from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
    }
    setTrace(map[metric])
  }

  const openCategoryTrace = (item: RankedBarItem) => {
    const { from, to } = counted()
    const when = periodText()
    setTrace({
      title: `${item.label} (${when})`,
      subtitle: formatCurrency(item.amount, getLocalCurrency()),
      formula: isYear()
        ? 'Sum of expenses in this category for the selected year'
        : `Sum of expenses in this category in ${when}`,
      inputs: [{ label: 'Category total', value: formatCurrency(item.amount, getLocalCurrency()) }],
      scope: countedScope(),
      filter: {
        type: 'expense',
        category: item.label,
        from,
        to,
        tagIds: selectedTagId() !== null ? [selectedTagId()!] : undefined,
      },
    })
  }

  const activeTrace = createMemo<CalcTrace | null>(() => {
    const raw = trace()
    if (!raw) return null
    const tag = activeTag()
    const ds = dataScope()
    const scope = [...(raw.scope ?? [])]
    if (tag && !scope.some((s) => s.startsWith('Tag:'))) {
      scope.push(`Tag: #${tag.name}`)
    }
    if (ds?.excludedCategories?.length && !scope.some((s) => /excluded:/i.test(s))) {
      const names = ds.excludedCategories.map((c) => c.name).join(', ')
      scope.push(`${ds.includeExcluded ? 'Including excluded' : 'Excluded'}: ${names}`)
    }
    const shouldExclude = !includeExcluded()
    const shouldNet = householdProfileIds().length > 1
    const attachScope = (f?: TransactionFilterParams): TransactionFilterParams | undefined => {
      if (!f) return f
      return {
        ...f,
        ...(tag && f.tag === undefined && !f.tagIds?.length ? { tag: tag.id } : {}),
        ...(shouldExclude && f.excludeExcluded === undefined ? { excludeExcluded: true } : {}),
        ...(shouldNet && f.netTransfers === undefined ? { netTransfers: true } : {}),
      }
    }
    return {
      ...raw,
      scope,
      filter: attachScope(raw.filter),
      breakdown: raw.breakdown?.map((item) => ({
        ...item,
        filter: attachScope(item.filter),
      })),
    }
  })

  const openDayDrillDown = async (day: HeatDay) => {
    setDayModalDate(day.date)
    setDayRows([])
    setDayNote(null)
    const plan = planDayDrillDown(day.date, selectedTagId(), activeIsTotalsOnly())
    // Single entries are not shared on a Totals only profile: the dialog's TotalsOnlyNote says so.
    if (plan.kind === 'totals-only') return
    setDayLoading(true)
    try {
      const res = await apiHouseholdGet<Transaction[] | { rows: Transaction[] }>(plan.path)
      setDayRows(listRows<Transaction>(res))
    } catch (e) {
      setDayNote(describeFailure(e).message)
    } finally {
      setDayLoading(false)
    }
  }

  const openDayInTransactions = (dateIso: string) => {
    const hash = buildTransactionFilterHash({
      type: 'expense',
      from: dateIso,
      to: dateIso,
      tagIds: selectedTagId() !== null ? [selectedTagId()!] : undefined,
    })
    setDayModalDate(null)
    window.location.hash = hash
    setPage('transactions')
  }

  // Dual straight-segment Income vs Expenses chart layout
  // On a phone the chart draws at about 300 px, so its drawing is 300 units wide: the 12-unit axis
  // labels then stay 12 px or more on screen instead of shrinking to half that.
  // It now draws at its real width and fills the card's height (chartBox.ts), one unit per pixel.
  const lineBox = createChartBox({ width: 620, height: 228 })
  const lineGeom = createMemo(() => {
    const W = lineBox.width()
    const H = lineBox.height()
    return lineBox.narrow()
      ? { W, H, pad: { top: 20, right: 70, bottom: 28, left: 48 } }
      : { W, H, pad: { top: 20, right: 86, bottom: 28, left: 60 } }
  })
  const LINE_W = () => lineGeom().W
  const LINE_H = () => lineGeom().H
  const LINE_PAD = () => lineGeom().pad
  const linePlotW = () => LINE_W() - LINE_PAD().left - LINE_PAD().right
  const linePlotH = () => LINE_H() - LINE_PAD().top - LINE_PAD().bottom

  const lineScale = createMemo(() => {
    const ms = yearMonths()
    return niceScale([...ms.map((m) => m.income), ...ms.map((m) => m.expense)], {
      includeZero: true,
      targetTicks: 3,
    })
  })

  const lineCoords = createMemo(() => {
    const s = lineScale()
    const ms = yearMonths()
    const rightX = LINE_PAD().left + linePlotW()
    const bottomY = LINE_PAD().top + linePlotH()
    return ms.map((m, i) => ({
      m,
      x: scaleX(i, ms.length, LINE_PAD().left, rightX),
      incY: scaleY(m.income, s.min, s.max, LINE_PAD().top, bottomY),
      expY: scaleY(m.expense, s.min, s.max, LINE_PAD().top, bottomY),
    }))
  })

  /**
   * The two end labels, each a name over its amount, placed so neither covers the other or a dot
   * (labelLayout.ts). Months where income and expenses end close together stack them.
   */
  const lineEndLabels = createMemo(() => {
    const pts = lineCoords()
    const last = pts[pts.length - 1]
    if (!last) return null
    const inc = wholeMoney(last.m.income)
    const exp = wholeMoney(last.m.expense)
    const block = (id: string, name: string, amount: string, y: number, priority: number) => {
      const w = Math.max(textWidth(name), textWidth(amount, 12, 600))
      return {
        id,
        w,
        h: 32,
        priority,
        anchor: { x: last.x, y },
        candidates: [
          { x: last.x + 10, y: y - 16 },
          { x: last.x + 10, y: y - 34 },
          { x: last.x + 10, y: y + 2 },
        ],
        slide: { step: 3, max: 80 },
      }
    }
    const dot = (y: number) => ({ x: last.x - 5, y: y - 5, w: 10, h: 10 })
    const { placed } = layoutLabels(
      [block('inc', 'Income', inc, last.incY, 2), block('exp', 'Expenses', exp, last.expY, 1)],
      {
        bounds: { x: LINE_PAD().left, y: 0, w: LINE_W() - LINE_PAD().left, h: LINE_H() - 18 },
        obstacles: [dot(last.incY), dot(last.expY)],
        gap: 3,
        leaderAfter: 12,
      }
    )
    const at = (id: string) => placed.find((p) => p.id === id) ?? null
    return { inc: at('inc'), exp: at('exp'), incText: inc, expText: exp }
  })

  const hoveredLinePt = createMemo(() => {
    const idx = lineHover()
    if (idx === null) return null
    return lineCoords()[idx] ?? null
  })

  const handleTabKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const count = ANALYTICS_TABS.length
    let nextIndex = index
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % count
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + count) % count
    else if (e.key === 'Home') nextIndex = 0
    else if (e.key === 'End') nextIndex = count - 1
    const nextTab = ANALYTICS_TABS[nextIndex]!.id
    setTab(nextTab)
    tabRefs[nextTab]?.focus()
  }

  // Tokenized 3-column SVG Cash Flow layout
  const flowModel = createMemo(() =>
    buildFlowLayout({
      totalIncome: totalIncome(),
      incomeSources: incomeSources(),
      sinks: buildFlowSinks(topFiveCategories(), totalExpenses(), totalKept()),
    })
  )

  return (
    <div class={shell.page} data-test-id="analytics-page">
      <header
        ref={headerRef}
        class={shell.pageHeader}
        classList={{
          [shell.headerSticky]: stickyPeriodBar(),
          [shell.headerStuck]: stickyPeriodBar() && stuck(),
        }}
        data-test-id="analytics-header"
        data-tour="analytics-header"
      >
        <div class={shell.titleWrap}>
          <PageTitle>Analytics</PageTitle>
        </div>

        <div class={shell.periodCtrl} role="group" aria-label="Select year">
          <button
            type="button"
            class={shell.periodStep}
            aria-label="Previous year"
            disabled={!canStepPrev()}
            onClick={() => {
              stepYear(-1)
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M15 6l-6 6 6 6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <select
            class={styles.yearSelect}
            aria-label="Select year"
            data-test-id="analytics-trends-year"
            value={isYear() ? String(selectedYear()) : 'period'}
            onChange={(e) => {
              const next = Number(e.currentTarget.value)
              if (Number.isInteger(next)) setPeriod({ mode: 'year', year: next })
            }}
          >
            {/* A month or a range carried over from another page: Analytics shows it, and says so. */}
            <Show when={!isYear()}>
              <option value="period" selected data-test-id="analytics-period-option">
                {periodText()}
              </option>
            </Show>
            <For each={[...availableYears()].reverse()}>
              {(yr) => (
                <option value={String(yr)} selected={isYear() && selectedYear() === yr}>
                  {yr}
                </option>
              )}
            </For>
          </select>
          <button
            type="button"
            class={shell.periodStep}
            aria-label="Next year"
            disabled={!canStepNext()}
            onClick={() => {
              stepYear(1)
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M9 6l6 6-6 6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>

        <div class={shell.tabPillsWrap}>
          <div class={shell.tabPills} role="tablist" aria-label="Analytics views">
            <For each={ANALYTICS_TABS}>
              {(item, index) => {
                const active = () => tab() === item.id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[item.id] = el
                    }}
                    type="button"
                    role="tab"
                    id={`analytics-tab-${item.id}`}
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls={`analytics-panel-${item.id}`}
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`analytics-tab-${item.id}`}
                    onClick={() => {
                      setTab(item.id)
                    }}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    {item.label}
                  </button>
                )
              }}
            </For>
          </div>
        </div>

        <div class={shell.headerRight}>
          <Show when={dataScope()}>
            {(scope) => (
              <DataScopeInfo
                text="Annual analytics data scope"
                scope={scope()}
                profiles={selectedProfileNames()}
                tagName={activeTag()?.name ?? null}
                onToggleIncludeExcluded={() => {
                  setIncludeExcluded((v) => !v)
                }}
                alwaysShow={false}
              />
            )}
          </Show>
          <select
            class={shell.ctrlSelect}
            data-test-id="analytics-tag-filter"
            aria-label="Filter analytics by tag"
            value={selectedTagId() === null ? '' : String(selectedTagId())}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setSelectedTagId(raw ? Number(raw) : null)
            }}
          >
            <option value="" selected={selectedTagId() === null}>
              All tags
            </option>
            <For each={tags.latest ?? []}>
              {(tag) => (
                <option value={String(tag.id)} selected={selectedTagId() === tag.id}>
                  #{tag.name}
                </option>
              )}
            </For>
          </select>
          <GlobalHeaderActions page="analytics" />
        </div>
      </header>

      <Show when={activeTag()}>
        {(tag) => (
          <div class={shell.tagBanner} data-test-id="analytics-tag-banner">
            <span>Filtering analytics by tag #{tag().name}.</span>
            <div class={shell.tagBannerActions}>
              <button
                type="button"
                class={shell.inlineLink}
                data-test-id="analytics-tag-transactions-link"
                onClick={() => {
                  const { from, to } = counted()
                  window.location.hash = buildTransactionFilterHash({
                    tagIds: [tag().id],
                    from,
                    to,
                  })
                  setPage('transactions')
                }}
              >
                View tagged transactions
              </button>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="analytics-tag-clear"
                onClick={() => {
                  setSelectedTagId(null)
                }}
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show
        when={!monthlyRes.loading || hasYearData() || hasVisibleError()}
        fallback={
          <div class={shell.pageGrid} data-test-id="loading-state" aria-busy="true">
            <div class={`${shell.card} ${shell.c12}`}>
              <div class={styles.loadingBlock} />
            </div>
          </div>
        }
      >
        <Show
          when={hasYearData() || hasVisibleError()}
          fallback={
            <div class={shell.pageGrid}>
              <section
                class={`${shell.card} ${shell.c12} ${shell.emptyCard}`}
                data-test-id="analytics-empty"
                data-tour="analytics-trends"
                data-tour-empty="true"
              >
                <h2 class={shell.emptyTitle}>No analytics data for {periodText()}</h2>
                <p class={shell.emptyCopy}>
                  Record or import transactions for {periodText()} to see monthly income, spending
                  breakdown, and daily spending intensity.
                </p>
                <button
                  type="button"
                  class={shell.btnPrimary}
                  onClick={() => {
                    window.location.hash = '#transactions'
                    setPage('transactions')
                  }}
                >
                  Open Transactions
                </button>
              </section>
            </div>
          }
        >
          <div class={shell.pageGrid}>
            {/* Unified 4-cell KPI strip */}
            <WidgetBoundary
              id="analytics-overview"
              title="Annual summary"
              error={monthlyRes.error}
              class={`${shell.c12} ${styles.gridFailure}`}
              onRetry={() => {
                void refetchMonthly()
              }}
            >
              <section
                class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12}`}
                aria-label="Annual summary"
                data-test-id="analytics-kpi-strip"
              >
                <div class={shell.kpiCell}>
                  <button
                    type="button"
                    class={shell.kpiButton}
                    data-test-id="analytics-monthly-income"
                    onClick={() => {
                      openMetricTrace('income')
                    }}
                  >
                    <span class={shell.kpiLabel}>
                      {isYear() ? `Income (${period().year})` : 'Income'}
                    </span>
                    <span class={`${shell.kpiValue} ${shell.kpiIncome}`}>
                      {wholeMoney(totalIncome())}
                    </span>
                    <span class={shell.kpiSub}>{averageNote(totalIncome())}</span>
                  </button>
                </div>

                <div class={shell.kpiCell}>
                  <button
                    type="button"
                    class={shell.kpiButton}
                    data-test-id="analytics-monthly-expense"
                    onClick={() => {
                      openMetricTrace('expense')
                    }}
                  >
                    <span class={shell.kpiLabel}>
                      {isYear() ? `Expenses (${period().year})` : 'Expenses'}
                    </span>
                    <span class={`${shell.kpiValue} ${shell.kpiExpense}`}>
                      {wholeMoney(totalExpenses())}
                    </span>
                    <span class={shell.kpiSub}>{averageNote(totalExpenses())}</span>
                  </button>
                </div>

                <div class={shell.kpiCell}>
                  <button
                    type="button"
                    class={shell.kpiButton}
                    data-test-id="analytics-monthly-kept"
                    onClick={() => {
                      openMetricTrace('kept')
                    }}
                  >
                    <span class={shell.kpiLabel}>Kept</span>
                    <span class={shell.kpiValue}>{wholeMoney(totalKept())}</span>
                    <span
                      class={shell.kpiSub}
                      classList={{
                        [shell.kpiPos]: (vsPrevYear() ?? 0) > 0,
                        [shell.kpiNeg]: (vsPrevYear() ?? 0) < 0,
                      }}
                    >
                      <Show when={vsPrevYear() !== null} fallback={averageNote(totalKept())}>
                        {`${vsPrevYear()! >= 0 ? '+' : ''}${wholeMoney(vsPrevYear()!)} vs ${previousText()}`}
                      </Show>
                    </span>
                  </button>
                </div>

                <div class={shell.kpiCell}>
                  <button
                    type="button"
                    class={shell.kpiButton}
                    data-test-id="analytics-monthly-savings"
                    onClick={() => {
                      openMetricTrace('rate')
                    }}
                  >
                    <span class={shell.kpiLabel}>Savings rate</span>
                    <span class={shell.kpiValue}>{savingsRate().toFixed(1)}%</span>
                    <span class={shell.kpiSub}>
                      Target 20% · {meetsSavingsTarget(savingsRate()) ? 'on track' : 'below target'}
                    </span>
                  </button>
                </div>
              </section>
            </WidgetBoundary>

            <Switch>
              <Match when={tab() === 'overview'}>
                <div
                  id="analytics-panel-overview"
                  role="tabpanel"
                  aria-labelledby="analytics-tab-overview"
                  class={`${shell.pageGrid} ${shell.c12}`}
                >
                  <WidgetBoundary
                    id="analytics-monthly"
                    title="Monthly income vs expenses"
                    error={monthlyRes.error}
                    class={`${shell.c7} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchMonthly()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c7}`}
                      data-test-id="analytics-income-expense-card"
                      data-tour="analytics-trends"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Monthly income vs expenses</h2>
                        <select
                          class={styles.monthSelect}
                          aria-label="Inspect month"
                          data-test-id="analytics-monthly-month"
                          value={String(selectedMonth())}
                          onChange={(e) => {
                            const idx = Number(e.currentTarget.value)
                            if (Number.isInteger(idx) && idx >= 0 && idx < yearMonths().length) {
                              setSelectedMonth(idx)
                              setLineHover(idx)
                            }
                          }}
                        >
                          <For each={yearMonths()}>
                            {(m, idx) => (
                              <option value={String(idx())} selected={selectedMonth() === idx()}>
                                {isYear()
                                  ? MONTH_NAMES[Number(m.ym.slice(5, 7)) - 1]
                                  : (m.title ?? m.label)}
                              </option>
                            )}
                          </For>
                        </select>
                      </div>
                      <p class={shell.cardDesc}>
                        <Show
                          when={!isYear()}
                          fallback={
                            <>
                              You kept {wholeMoney(totalKept())} across 12 months in {period().year}
                              , averaging {wholeMoney(perMonthOf(totalKept()))} a month.
                            </>
                          }
                        >
                          You kept {wholeMoney(totalKept())} in {periodText()}
                          {avgMonths() > 1
                            ? `, averaging ${wholeMoney(perMonthOf(totalKept()))} a month`
                            : ''}
                          .
                          {monthSpanLabel(chartMonths()) !== monthSpanLabel(figuresWindow())
                            ? ` The chart shows ${monthSpanLabel(chartMonths())}.`
                            : ''}
                        </Show>
                      </p>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <div ref={lineBox.ref} class={chartBoxClass}>
                          <ChartFrame
                            sentence={`Monthly income versus expenses for ${chartText()}`}
                            testId="analytics-income-expense-chart"
                            class={chartBoxFrameClass}
                            style={lineBox.frameStyle()}
                          >
                            <svg
                              class={styles.chartSvg}
                              viewBox={`0 0 ${LINE_W()} ${LINE_H()}`}
                              role="img"
                              aria-label={`Monthly income versus expenses for ${chartText()}`}
                              onMouseLeave={() => {
                                setLineHover(null)
                              }}
                            >
                              <For each={lineScale().ticks}>
                                {(tick) => {
                                  const y = () =>
                                    scaleY(
                                      tick,
                                      lineScale().min,
                                      lineScale().max,
                                      LINE_PAD().top,
                                      LINE_PAD().top + linePlotH()
                                    )
                                  return (
                                    <>
                                      <line
                                        x1={LINE_PAD().left}
                                        y1={y()}
                                        x2={LINE_W() - LINE_PAD().right}
                                        y2={y()}
                                        class={styles.gridLine}
                                      />
                                      <text
                                        x={LINE_PAD().left - 8}
                                        y={y() + 4}
                                        text-anchor="end"
                                        class={styles.axisText}
                                      >
                                        {formatAxisAmount(tick)}
                                      </text>
                                    </>
                                  )
                                }}
                              </For>

                              <For each={lineCoords()}>
                                {(pt, i) => (
                                  // A phone has room for every third month at a readable size.
                                  <Show when={!lineBox.narrow() || i() % 3 === 0}>
                                    <text
                                      x={pt.x}
                                      y={LINE_H() - 6}
                                      text-anchor="middle"
                                      class={styles.axisText}
                                    >
                                      {pt.m.label}
                                    </text>
                                  </Show>
                                )}
                              </For>

                              <path
                                d={lineCoords()
                                  .map(
                                    (p, i) =>
                                      `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.incY.toFixed(1)}`
                                  )
                                  .join(' ')}
                                class={styles.incomeStroke}
                              />
                              <path
                                d={lineCoords()
                                  .map(
                                    (p, i) =>
                                      `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.expY.toFixed(1)}`
                                  )
                                  .join(' ')}
                                class={styles.expenseStroke}
                              />

                              <For each={lineCoords()}>
                                {(pt) => (
                                  <>
                                    <circle
                                      cx={pt.x}
                                      cy={pt.incY}
                                      r={3.2}
                                      class={styles.incomeDot}
                                    />
                                    <circle
                                      cx={pt.x}
                                      cy={pt.expY}
                                      r={3.2}
                                      class={styles.expenseDot}
                                    />
                                    <rect
                                      x={pt.x - linePlotW() / 24}
                                      y={LINE_PAD().top}
                                      width={linePlotW() / 12}
                                      height={linePlotH()}
                                      class={styles.hitCol}
                                      tabIndex={0}
                                      aria-label={`${pt.m.title ?? pt.m.label}: Income ${wholeMoney(pt.m.income)}, Expenses ${wholeMoney(pt.m.expense)}`}
                                      onMouseEnter={() => {
                                        setLineHover(pt.m.index)
                                      }}
                                      onFocus={() => {
                                        setLineHover(pt.m.index)
                                      }}
                                      onBlur={() => {
                                        setLineHover(null)
                                      }}
                                    />
                                  </>
                                )}
                              </For>

                              <Show when={lineEndLabels()}>
                                {(lbl) => (
                                  <For
                                    each={[
                                      {
                                        box: lbl().inc,
                                        name: 'Income',
                                        amount: lbl().incText,
                                        cls: styles.endLabelIncome,
                                      },
                                      {
                                        box: lbl().exp,
                                        name: 'Expenses',
                                        amount: lbl().expText,
                                        cls: styles.endLabelExpense,
                                      },
                                    ]}
                                  >
                                    {(item) => (
                                      <Show when={item.box}>
                                        {(box) => (
                                          <>
                                            <Show when={box().leader}>
                                              {(l) => (
                                                <line
                                                  x1={l().x1}
                                                  y1={l().y1}
                                                  x2={l().x2}
                                                  y2={l().y2}
                                                  class={styles.labelLeader}
                                                />
                                              )}
                                            </Show>
                                            <text
                                              x={box().x}
                                              y={box().y + 11}
                                              class={styles.endLabelMuted}
                                              data-chart-label="end"
                                            >
                                              {item.name}
                                            </text>
                                            <text x={box().x} y={box().y + 27} class={item.cls}>
                                              {item.amount}
                                            </text>
                                          </>
                                        )}
                                      </Show>
                                    )}
                                  </For>
                                )}
                              </Show>
                            </svg>

                            <Show when={hoveredLinePt()}>
                              {(pt) => (
                                <ChartTooltip
                                  visible={true}
                                  xPercent={(pt().x / LINE_W()) * 100}
                                  yPercent={(Math.min(pt().incY, pt().expY) / LINE_H()) * 100}
                                  title={pt().m.title ?? pt().m.label}
                                  entries={[
                                    {
                                      label: 'Income',
                                      value: wholeMoney(pt().m.income),
                                      tone: 'positive',
                                    },
                                    {
                                      label: 'Expenses',
                                      value: wholeMoney(pt().m.expense),
                                      tone: 'negative',
                                    },
                                    {
                                      label: 'Kept',
                                      value: wholeMoney(pt().m.kept),
                                      tone: pt().m.kept >= 0 ? 'positive' : 'negative',
                                    },
                                  ]}
                                />
                              )}
                            </Show>
                          </ChartFrame>
                        </div>
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-by-category"
                    title="Where it went"
                    error={expenseCatsRes.error}
                    class={`${shell.c5} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchExpenseCats()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c5}`}
                      data-test-id="analytics-where-it-went"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Where it went</h2>
                      </div>
                      <p class={shell.cardDesc}>
                        Top {topFiveCategories().length} categories account for {topFiveSharePct()}%
                        of your {wholeMoney(totalExpenses())}{' '}
                        {isYear() ? 'annual spending' : `spending in ${periodText()}`}.
                      </p>
                      <div class={shell.cardBody}>
                        <Show
                          when={rankedCategoryItems().length > 0}
                          fallback={
                            <p class={shell.cardDesc}>
                              No categorized spending recorded in {periodText()}.
                            </p>
                          }
                        >
                          <RankedBars
                            sentence={`Top spending categories in ${periodText()}`}
                            items={rankedCategoryItems()}
                            onItemTrace={openCategoryTrace}
                          />
                        </Show>
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-heatmap"
                    title="Daily spending"
                    error={heatmapRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchHeatmap()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="analytics-heatmap-card"
                      data-tour="analytics-heatmap"
                    >
                      <div class={shell.cardHead}>
                        <div>
                          <h2 class={shell.cardTitle}>Daily spending, {selectedYear()}</h2>
                          <Show when={!isYear()}>
                            <p class={shell.cardDesc}>
                              Heatmaps show whole years, so this one shows {selectedYear()}.
                            </p>
                          </Show>
                        </div>
                      </div>
                      <div class={shell.cardBody}>
                        <HeatGrid
                          sentence={`Daily spending heatmap for ${selectedYear()}`}
                          mode="year"
                          year={selectedYear()}
                          days={heatDays()}
                          onDaySelect={(day) => {
                            void openDayDrillDown(day)
                          }}
                        />
                      </div>
                    </section>
                  </WidgetBoundary>
                </div>
              </Match>

              <Match when={tab() === 'trends'}>
                <div
                  id="analytics-panel-trends"
                  role="tabpanel"
                  aria-labelledby="analytics-tab-trends"
                  class={`${shell.pageGrid} ${shell.c12}`}
                >
                  <WidgetBoundary
                    id="analytics-net-kept"
                    title="Monthly net kept"
                    error={monthlyRes.error}
                    class={`${shell.c7} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchMonthly()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c7}`}
                      data-test-id="analytics-net-kept-card"
                    >
                      <div class={shell.cardHead}>
                        <InfoTipRow>
                          <h2 class={shell.cardTitle}>Monthly net kept, {chartText()}</h2>
                          <InfoTip
                            text="Months you kept money rise above zero. Months you spent more than you earned drop below it."
                            label="About Monthly net kept"
                            testId="analytics-net-kept-info"
                            overhang
                          />
                        </InfoTipRow>
                      </div>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <BarChart
                          sentence={`Monthly net kept across ${chartText()}`}
                          seriesLabel="Net kept"
                          tone="ink"
                          bars={yearMonths().map((m) => ({
                            label: m.label,
                            value: m.kept,
                            tooltipTitle: m.title ?? m.label,
                          }))}
                        />
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-qrate"
                    title="Quarterly savings rate"
                    error={monthlyRes.error}
                    class={`${shell.c5} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchMonthly()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c5}`}
                      data-test-id="analytics-qrate-card"
                    >
                      <div class={shell.cardHead}>
                        <InfoTipRow>
                          <h2 class={shell.cardTitle}>Quarterly savings rate</h2>
                          <InfoTip
                            text={`The dashed line on each bar marks the ${SAVINGS_TARGET_PCT}% savings target.`}
                            label="About Quarterly savings rate"
                            testId="analytics-qrate-info"
                            overhang
                          />
                        </InfoTipRow>
                      </div>
                      <div class={shell.cardBody}>
                        <div class={styles.quarterList}>
                          <For each={quarters()}>
                            {(q) => {
                              const widthPct = quarterBarWidthPct(q.rate)
                              return (
                                <div class={styles.quarterItem}>
                                  <div class={styles.quarterTop}>
                                    <span class={styles.quarterName}>{q.label}</span>
                                    <span class={styles.quarterRight}>
                                      <span class={styles.quarterRate}>{q.rate.toFixed(1)}%</span>
                                      <span class={styles.quarterKept}>{wholeMoney(q.kept)}</span>
                                    </span>
                                  </div>
                                  <div class={styles.quarterTrack}>
                                    <div
                                      class={styles.quarterFill}
                                      style={{ width: `${widthPct.toFixed(1)}%` }}
                                    />
                                    <div class={styles.quarterTarget} title="20% target" />
                                  </div>
                                </div>
                              )
                            }}
                          </For>
                        </div>
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-quarters"
                    title="Quarterly cash-flow summary"
                    error={monthlyRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchMonthly()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="analytics-quarters-table"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Quarterly cash-flow summary</h2>
                      </div>
                      <div class={`${shell.cardBody} ${shell.scrollXWrap}`}>
                        <table class={shell.dataTable}>
                          <thead>
                            <tr>
                              <th>Quarter</th>
                              <th class={shell.numCell}>Income</th>
                              <th class={shell.numCell}>Expenses</th>
                              <th class={shell.numCell}>Kept</th>
                              <th class={shell.numCell}>Savings rate</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={quarters()}>
                              {(q) => (
                                <tr>
                                  <td>{q.label}</td>
                                  <td class={`${shell.numCell} ${shell.kpiIncome}`}>
                                    {wholeMoney(q.income)}
                                  </td>
                                  <td class={`${shell.numCell} ${shell.kpiExpense}`}>
                                    {wholeMoney(q.expense)}
                                  </td>
                                  <td class={shell.numCell}>{wholeMoney(q.kept)}</td>
                                  <td class={shell.numCell}>{q.rate.toFixed(1)}%</td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </WidgetBoundary>
                </div>
              </Match>

              <Match when={tab() === 'flow'}>
                <div
                  id="analytics-panel-flow"
                  role="tabpanel"
                  aria-labelledby="analytics-tab-flow"
                  class={`${shell.pageGrid} ${shell.c12}`}
                >
                  <WidgetBoundary
                    id="analytics-flow"
                    title="Cash flow"
                    error={monthlyRes.error ?? expenseCatsRes.error ?? incomeCatsRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      if (monthlyRes.error) void refetchMonthly()
                      if (expenseCatsRes.error) void refetchExpenseCats()
                      if (incomeCatsRes.error) void refetchIncomeCats()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="analytics-flow-card"
                      data-tour="analytics-sankey"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>Cash flow, {periodText()}</h2>
                      </div>
                      <p class={shell.cardDesc}>
                        {wholeMoney(totalIncome())} in income flowed into{' '}
                        {wholeMoney(totalExpenses())} of spending and{' '}
                        {wholeMoney(Math.max(0, totalKept()))} kept.
                      </p>
                      <div class={`${shell.cardBody} ${shell.scrollXWrap}`}>
                        <Show
                          when={totalIncome() > 0 || totalExpenses() > 0}
                          fallback={
                            <p class={shell.cardDesc}>No cash-flow activity in {periodText()}.</p>
                          }
                        >
                          <div class={styles.flowFrameWrap}>
                            <ChartFrame
                              sentence={`Cash flow for ${periodText()} from income into spending categories and savings`}
                              testId="analytics-flow-svg"
                            >
                              <svg
                                class={styles.flowSvg}
                                viewBox={`0 0 ${flowModel().W} ${flowModel().H}`}
                                role="img"
                                aria-label={`Cash flow for ${periodText()}`}
                                onMouseLeave={() => {
                                  setFlowHover(null)
                                }}
                              >
                                <For each={flowModel().leftLinks}>
                                  {(link) => (
                                    <path
                                      d={link.d}
                                      class={styles.flowRibbonPrimary}
                                      tabIndex={0}
                                      aria-label={`${link.name}: ${wholeMoney(link.amount)}`}
                                      onMouseEnter={() => {
                                        setFlowHover({
                                          title: link.name,
                                          entries: [
                                            {
                                              label: 'Annual inflow',
                                              value: wholeMoney(link.amount),
                                              tone: 'positive',
                                            },
                                          ],
                                          xPercent: link.xPct,
                                          yPercent: link.yPct,
                                        })
                                      }}
                                      onFocus={() => {
                                        setFlowHover({
                                          title: link.name,
                                          entries: [
                                            {
                                              label: 'Annual inflow',
                                              value: wholeMoney(link.amount),
                                              tone: 'positive',
                                            },
                                          ],
                                          xPercent: link.xPct,
                                          yPercent: link.yPct,
                                        })
                                      }}
                                      onBlur={() => {
                                        setFlowHover(null)
                                      }}
                                    />
                                  )}
                                </For>

                                <For each={flowModel().rightLinks}>
                                  {(link) => (
                                    <path
                                      d={link.d}
                                      class={
                                        link.kept ? styles.flowRibbonKept : styles.flowRibbonPrimary
                                      }
                                      tabIndex={0}
                                      aria-label={`${link.name}: ${wholeMoney(link.amount)}`}
                                      onMouseEnter={() => {
                                        setFlowHover({
                                          title: link.name,
                                          entries: [
                                            {
                                              label: link.kept ? 'Net kept' : 'Annual outflow',
                                              value: wholeMoney(link.amount),
                                              tone: link.kept ? 'positive' : 'default',
                                            },
                                          ],
                                          xPercent: link.xPct,
                                          yPercent: link.yPct,
                                        })
                                      }}
                                      onFocus={() => {
                                        setFlowHover({
                                          title: link.name,
                                          entries: [
                                            {
                                              label: link.kept ? 'Net kept' : 'Annual outflow',
                                              value: wholeMoney(link.amount),
                                              tone: link.kept ? 'positive' : 'default',
                                            },
                                          ],
                                          xPercent: link.xPct,
                                          yPercent: link.yPct,
                                        })
                                      }}
                                      onBlur={() => {
                                        setFlowHover(null)
                                      }}
                                    />
                                  )}
                                </For>

                                <For each={flowModel().srcNodes}>
                                  {(node) => (
                                    <>
                                      <rect
                                        x={flowModel().leftX}
                                        y={node.y}
                                        width={flowModel().nodeW}
                                        height={node.h}
                                        rx={3}
                                        class={styles.flowNodePrimary}
                                      />
                                      <text
                                        x={flowModel().leftX - 10}
                                        y={node.y + node.h / 2 - 2}
                                        text-anchor="end"
                                        class={styles.flowLabel}
                                      >
                                        {node.name}
                                      </text>
                                      <text
                                        x={flowModel().leftX - 10}
                                        y={node.y + node.h / 2 + 13}
                                        text-anchor="end"
                                        class={styles.flowLabelMuted}
                                      >
                                        {wholeMoney(node.amount)}
                                      </text>
                                    </>
                                  )}
                                </For>

                                <rect
                                  x={flowModel().midX}
                                  y={flowModel().midY}
                                  width={flowModel().nodeW}
                                  height={flowModel().midH}
                                  rx={3}
                                  class={styles.flowNodePrimary}
                                />
                                <text
                                  x={flowModel().midX + flowModel().nodeW / 2}
                                  y={flowModel().midY - 8}
                                  text-anchor="middle"
                                  class={styles.flowLabelStrong}
                                >
                                  Income {wholeMoney(totalIncome())}
                                </text>

                                <For each={flowModel().sinkNodes}>
                                  {(node) => (
                                    <>
                                      <rect
                                        x={flowModel().rightX}
                                        y={node.y}
                                        width={flowModel().nodeW}
                                        height={node.h}
                                        rx={3}
                                        class={
                                          node.kept ? styles.flowNodeKept : styles.flowNodePrimary
                                        }
                                      />
                                      <text
                                        x={flowModel().rightX + flowModel().nodeW + 10}
                                        y={node.y + node.h / 2 + 4}
                                        class={
                                          node.kept ? styles.flowLabelStrong : styles.flowLabel
                                        }
                                      >
                                        {node.name} · {wholeMoney(node.amount)}
                                      </text>
                                    </>
                                  )}
                                </For>
                              </svg>

                              <Show when={flowHover()}>
                                {(tip) => (
                                  <ChartTooltip
                                    visible={true}
                                    xPercent={tip().xPercent}
                                    yPercent={tip().yPercent}
                                    title={tip().title}
                                    entries={tip().entries}
                                  />
                                )}
                              </Show>
                            </ChartFrame>
                          </div>
                        </Show>
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-flow-heatmap"
                    title="Daily spending"
                    error={heatmapRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchHeatmap()
                    }}
                  >
                    <section class={`${shell.card} ${shell.c12}`}>
                      <div class={shell.cardHead}>
                        <div>
                          <h2 class={shell.cardTitle}>Daily spending, {selectedYear()}</h2>
                          <Show when={!isYear()}>
                            <p class={shell.cardDesc}>
                              Heatmaps show whole years, so this one shows {selectedYear()}.
                            </p>
                          </Show>
                        </div>
                      </div>
                      <div class={shell.cardBody}>
                        <HeatGrid
                          sentence={`Daily spending heatmap for ${selectedYear()}`}
                          mode="year"
                          year={selectedYear()}
                          days={heatDays()}
                          onDaySelect={(day) => {
                            void openDayDrillDown(day)
                          }}
                        />
                      </div>
                    </section>
                  </WidgetBoundary>
                </div>
              </Match>
            </Switch>
          </div>
        </Show>
      </Show>

      {/* Heatmap day drill-down modal */}
      <Show when={dayModalDate()}>
        {(dateIso) => (
          <div
            ref={(el) => {
              dialogFocus(el, {
                onEscape: () => {
                  setDayModalDate(null)
                },
              })
            }}
            class={shell.modalOverlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="analytics-day-modal-title"
            data-test-id="analytics-day-modal"
            onClick={(e) => {
              if (e.target === e.currentTarget) setDayModalDate(null)
            }}
          >
            <div class={shell.modal}>
              <div class={shell.modalHeader}>
                <h2 id="analytics-day-modal-title" class={shell.modalTitle}>
                  Spending on {formatDate(dateIso())}
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label="Close day details"
                  onClick={() => {
                    setDayModalDate(null)
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
              </div>

              <Show when={activeIsTotalsOnly()}>
                <TotalsOnlyNote id="analytics-day-totals-only" title="Daily entries" />
              </Show>

              {/* On a profile known to be totals only, TotalsOnlyNote above already says why; a
                  refusal from the day's read would say it a second time. */}
              <Show when={!activeIsTotalsOnly() && dayNote()}>
                {(note) => (
                  <p class={styles.dayNote} data-test-id="analytics-day-note">
                    {note()}
                  </p>
                )}
              </Show>

              <Show when={dayLoading()}>
                <p class={styles.dayNote}>Loading entries...</p>
              </Show>

              <Show
                when={
                  !activeIsTotalsOnly() && !dayLoading() && !dayNote() && dayRows().length === 0
                }
              >
                <p class={styles.dayNote}>
                  No expense entries recorded on {formatDate(dateIso())}.
                </p>
              </Show>

              <Show when={dayRows().length > 0}>
                <div class={styles.dayList}>
                  <For each={dayRows()}>
                    {(tx) => (
                      <div class={styles.dayRow}>
                        <div class={styles.dayRowCopy}>
                          <span class={styles.dayRowTitle}>
                            {tx.description || tx.category_name || 'Expense'}
                          </span>
                          <span class={styles.dayRowSub}>
                            {tx.category_name || 'Uncategorized'}
                          </span>
                        </div>
                        <span class={styles.dayRowAmt}>
                          {formatCurrency(Math.abs(tx.amount), getLocalCurrency())}
                        </span>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              <div class={shell.modalFooter}>
                <Show when={!activeIsTotalsOnly()}>
                  <button
                    type="button"
                    class={shell.btnSecondary}
                    onClick={() => {
                      openDayInTransactions(dateIso())
                    }}
                  >
                    Open in Transactions
                  </button>
                </Show>
                <button
                  type="button"
                  class={shell.btnPrimary}
                  onClick={() => {
                    setDayModalDate(null)
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </Show>

      <TraceDrawer
        trace={activeTrace()}
        onClose={() => {
          setTrace(null)
        }}
      />
    </div>
  )
}
