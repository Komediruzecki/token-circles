/**
 * Redesigned Analytics page.
 *
 * Matches the locked Round-2 spec:
 * - Transparent resting header -> sticky top fade on scroll (title, year stepper, Overview /
 *   Trends / Flow & heatmap segmented pills, tag filter + DataScopeInfo).
 * - Unified 4-cell flat KPI strip (Income, Expenses, Kept with YoY delta, Savings rate).
 * - Overview: straight-segment dual-line Income vs Expenses + stacked RankedBars Where it went
 *   + full-width monochrome azure HeatGrid with day drill-down modal.
 * - Trends: zero-baseline Monthly net kept BarChart + Quarterly savings rate (20% target guide)
 *   + Quarterly cash-flow summary hairline table.
 * - Flow & heatmap: tokenized 3-column SVG Cash Flow diagram + full-year HeatGrid.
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
import { cashFlowHasCents } from '../../../../shared/cashFlow'
import { formatDate } from '../../../../shared/dateFormat'
import { monthsSpanned } from '../../../../shared/dateWindow'
import { formatNumber, formatPercent } from '../../../../shared/i18n/format'
import { comparedLabel, periodComparison } from '../../../../shared/periodComparison'
import { parseTagIdParam } from '../../../../shared/tagFilter'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { getCategorySvg } from '../../components/CategoryIcon'
import { BarChart, HeatGrid, IncomeExpenseChart, RankedBars } from '../../components/charts'
import DataScopeInfo from '../../components/DataScopeInfo'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import TraceDrawer from '../../components/TraceDrawer'
import { TRACE } from '../../components/TraceDrawer.messages'
import { scopeFacts, shareText } from '../../components/traceFacts'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { answered, firstReadOut } from '../../core/answered'
import { api, apiHouseholdGet, formatCurrency, getLocalCurrency, listRows } from '../../core/api'
import { householdProfileIds } from '../../core/apiProfileScope'
import { getProfileVersion, setPage, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { setHashParam } from '../../core/hashRoute'
import { describeFailure, withinTime } from '../../core/loadFailure'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { stickyPeriodBar } from '../../core/uiPrefs'
import { createViewChoice } from '../../core/viewChoice'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import {
  chartWindow,
  label as periodLabel,
  localToday,
  monthIn,
  monthPeriod,
  monthSpanLabel,
  periodsEqual,
  shift,
  toRange,
} from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import { ANALYTICS } from './analytics.messages'
import {
  analyticsQuerySuffix,
  availableYearList,
  buildWindowMonths,
  buildWindowQuarters,
  categoryShareOfExpensesPct,
  countedWindow,
  hasAnyYearData,
  heatDaysFromDates,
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
import CashFlowChart from './CashFlowChart'
import type { CashFlowReply, FlowItem } from '../../../../shared/cashFlow'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { HeatDay, RankedBarItem } from '../../components/charts'
import type { CalcTrace, TraceBreakdownItem, TraceFact } from '../../components/TraceDrawer'
import type { Transaction } from '../../types/models'
import type { CategoryTrendsRow, MonthlyStatsRow, YearMonthPoint } from './analyticsMath'
import type { FlowSide } from './CashFlowChart'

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

const ANALYTICS_TABS: readonly AnalyticsTab[] = ['overview', 'trends', 'flow']

const wholeMoney = (amount: number) =>
  stripZeroCents(formatCurrency(Math.round(amount), getLocalCurrency()))
/** A savings rate, always with one decimal: "7.0%". */
const rateText = (rate: number) =>
  formatPercent(Number(rate.toFixed(1)), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  })
const targetText = () => formatPercent(SAVINGS_TARGET_PCT)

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

  const [tab, setTab] = createViewChoice<AnalyticsTab>('analytics.tab', 'overview')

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
  /** The day the figures are counted to, while the period runs past it. */
  const countedTo = () => (counted().to === figuresWindow().to ? null : counted().to)
  const upTo = (day: string | null): TraceFact[] =>
    day === null ? [] : [{ label: TRACE.countedUpTo, value: formatDate(day) }]
  const countedFacts = () => upTo(countedTo())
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
  const [includeExcluded, setIncludeExcluded] = createViewChoice<boolean>(
    'analytics.includeExcluded',
    false
  )
  const [selectedTagId, setSelectedTagId] = createSignal<number | null>(readHashTagId())
  /** What the open drawer shows. One of the page's own figures is worked out as the drawer is drawn, so it
   * follows the page while other days are read. */
  const [trace, setTrace] = createSignal<(() => CalcTrace) | null>(null)
  const openTrace = (read: () => CalcTrace) => {
    setTrace(() => read)
  }

  // Heatmap day drill-down modal state
  const [dayModalDate, setDayModalDate] = createSignal<string | null>(null)
  useSheetViewport(() => dayModalDate() !== null)
  const [dayRows, setDayRows] = createSignal<Transaction[]>([])
  const [dayLoading, setDayLoading] = createSignal(false)
  /** Why the day did not load. */
  const [dayError, setDayError] = createSignal<{ error: unknown } | null>(null)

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
    const list = answered(tags)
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

  // The cash flow chart's sources and categories, for the days the figures count, so they add up
  // to Income and Expenses above it (shared/cashFlow.ts).
  const [cashFlowRes, { refetch: refetchCashFlow }] = createResource(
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
        apiHouseholdGet<CashFlowReply>(
          `/api/analytics/cash-flow?from=${window.from}&to=${window.to}${suffix}`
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
    monthlyRes.error ? [] : (answered(monthlyRes) ?? [])
  const expenseCatsData = (): CategoryTrendsResponse | undefined =>
    expenseCatsRes.error ? undefined : answered(expenseCatsRes)
  const cashFlowData = (): CashFlowReply | undefined => answered(cashFlowRes)
  const heatmapData = (): HeatmapResponse | undefined =>
    heatmapRes.error ? undefined : answered(heatmapRes)
  /** The cards come in together: none says there is nothing while its own read is out. */
  const opening = () => firstReadOut(monthlyRes, previousRes, expenseCatsRes, heatmapRes)
  const hasVisibleError = () =>
    Boolean(
      monthlyRes.error ||
      expenseCatsRes.error ||
      heatmapRes.error ||
      (tab() === 'flow' && cashFlowRes.error)
    )

  createEffect(() => {
    if (!opening()) signalPageReady('analytics')
  })

  const availableYears = createMemo(() =>
    availableYearList(answered(yearsData) ?? [], selectedYear())
  )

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
    return (answered(tags) ?? []).find((t) => t.id === tid) ?? null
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
    avgMonths() > 1 ? ANALYTICS.average({ amount: wholeMoney(perMonthOf(total)) }) : periodText()

  const prevYearKept = createMemo<number | null>(() => {
    const rows = answered(previousRes)
    if (!rows || rows.length === 0) return null
    return rows.reduce((sum, r) => sum + ((r.income ?? 0) - (r.expense ?? 0)), 0)
  })
  /**
   * What Kept is compared with: "2024", "Feb 2025", "1–22 Nov" while the month runs (the one before
   * today's, so its year is no news and a phone's cell has no room for it), or the range before.
   */
  const previousText = () => {
    const c = comparison()
    if (c) return comparedLabel(period().mode === 'year' ? 'year' : 'month', c, !c.partial)
    const prev = previousPeriod()
    if (!prev) return ''
    if (prev.mode === 'year') return String(prev.year)
    if (prev.mode === 'month') return formatDate(new Date(prev.year, prev.month ?? 0, 1), 'month')
    return prev.preset === 'custom' ? ANALYTICS.periodBefore : periodLabel(prev)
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

  const dataScope = createMemo(
    () => expenseCatsData()?.dataScope ?? heatmapData()?.dataScope ?? undefined
  )

  // How each figure adds up, for its drawer. The amounts are to the cent, where the page rounds them:
  // so the parts add up to the figure as they are written.
  const exact = (amount: number) => formatCurrency(amount, getLocalCurrency())

  /** The entries of the days the figures count, under the page's tag. */
  const countedEntries = (more: TransactionFilterParams = {}): TransactionFilterParams => {
    const tagId = selectedTagId()
    return {
      ...more,
      from: counted().from,
      to: counted().to,
      tagIds: tagId !== null ? [tagId] : undefined,
    }
  }

  /**
   * Expenses by category, the entries without one included: the cash flow chart's list, once it is
   * in for this total. `ranked` leaves those entries out, so it may add up to less.
   */
  const expenseParts = (
    total: number,
    ranked: { name: string; amount: number; uncategorised?: true }[]
  ): TraceBreakdownItem[] => {
    const flow = cashFlowData()
    const whole = flow !== undefined && Math.abs(flow.expense - total) < 0.01
    return (whole ? flow.expenseCategories : ranked).map((part) => ({
      label: part.uncategorised ? TRACE.noCategory : part.name,
      value: exact(part.amount),
      ...(total > 0 ? { share: shareText(part.amount, total) } : {}),
      filter: countedEntries({
        type: 'expense',
        ...(part.uncategorised ? { uncategorised: true } : { category: part.name }),
      }),
    }))
  }

  /** A month's days, as far as the figures count them: a range may begin or end inside it. */
  const countedDaysOf = (ym: string): { from: string; to: string } => {
    const month = toRange(monthPeriod(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1))
    const { from, to } = counted()
    return { from: month.from > from ? month.from : from, to: month.to < to ? month.to : to }
  }

  /** Income month by month. In one month alone the only part would be the figure again. */
  const incomeParts = (): TraceBreakdownItem[] => {
    const months = figureMonths().filter((m) => m.income !== 0)
    if (months.length < 2) return []
    return months.map((m) => ({
      label: formatDate(m.ym, 'monthLong'),
      value: exact(m.income),
      filter: { ...countedEntries({ type: 'income' }), ...countedDaysOf(m.ym) },
    }))
  }

  const metricTrace = (metric: 'income' | 'expense' | 'kept' | 'rate'): CalcTrace => {
    const days = periodText()
    const inc = totalIncome()
    const exp = totalExpenses()
    const kept = totalKept()
    const averaged = (total: number): TraceFact[] => {
      const n = avgMonths()
      return [
        ...(n > 1
          ? [
              {
                label: TRACE.average(n, { n: formatNumber(n) }),
                value: wholeMoney(perMonthOf(total)),
              },
            ]
          : []),
        ...countedFacts(),
      ]
    }
    if (metric === 'income') {
      return {
        title: TRACE.income,
        days,
        total: exact(inc),
        facts: averaged(inc),
        breakdown: incomeParts(),
        filter: countedEntries({ type: 'income' }),
      }
    }
    if (metric === 'expense') {
      return {
        title: TRACE.expenses,
        days,
        total: exact(exp),
        facts: averaged(exp),
        // While other days are read, the ranking on the page is the last ones'.
        breakdown: expenseParts(exp, expenseCatsRes.loading ? [] : topCategories()),
        filter: countedEntries({ type: 'expense' }),
      }
    }
    if (metric === 'kept') {
      return {
        title: TRACE.kept,
        days,
        total: exact(kept),
        facts: countedFacts(),
        breakdown: [
          {
            label: TRACE.income,
            value: exact(inc),
            filter: countedEntries({ type: 'income' }),
          },
          {
            label: TRACE.expenses,
            value: exact(-exp),
            filter: countedEntries({ type: 'expense' }),
          },
        ],
        filter: countedEntries(),
      }
    }
    return {
      title: TRACE.savingsRate,
      days,
      total: formatPercent(savingsRate(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      made: TRACE.keptByIncome,
      facts: countedFacts(),
      breakdown: [
        { label: TRACE.kept, value: exact(kept) },
        { label: TRACE.income, value: exact(inc) },
      ],
      filter: countedEntries(),
    }
  }
  const openMetricTrace = (metric: 'income' | 'expense' | 'kept' | 'rate') => {
    openTrace(() => metricTrace(metric))
  }

  /** A category that was pressed keeps its figure and its days. Only the words follow the language. */
  const openPressed = (title: () => string, amount: number, entries: TransactionFilterParams) => {
    const shown = period()
    const day = countedTo()
    const filter = countedEntries(entries)
    openTrace(() => ({
      title: title(),
      days: periodLabel(shown),
      total: exact(amount),
      facts: upTo(day),
      filter,
    }))
  }

  const openCategoryTrace = (item: RankedBarItem) => {
    openPressed(() => item.label, item.amount, { type: 'expense', category: item.label })
  }

  const activeTrace = createMemo<CalcTrace | null>(() => {
    const raw = trace()?.()
    if (!raw) return null
    const tag = activeTag()
    // The heatmap's answer names every category left out: on this device the ranking's has only the
    // ones for expenses, which are not all that is left out of income.
    const scope = heatmapData()?.dataScope ?? dataScope()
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
      facts: [...(raw.facts ?? []), ...scopeFacts(raw.filter, tag?.name, scope)],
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
    setDayError(null)
    const plan = planDayDrillDown(day.date, selectedTagId(), activeIsTotalsOnly())
    // Single entries are not shared on a Totals only profile: the dialog's TotalsOnlyNote says so.
    if (plan.kind === 'totals-only') return
    setDayLoading(true)
    try {
      const res = await apiHouseholdGet<Transaction[] | { rows: Transaction[] }>(plan.path)
      setDayRows(listRows<Transaction>(res))
    } catch (e) {
      setDayError({ error: e })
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

  /** "You kept €900 in 2026, averaging €75 a month." One month has no average. */
  const keptText = () => {
    const amount = wholeMoney(totalKept())
    const average = wholeMoney(perMonthOf(totalKept()))
    if (isYear()) return ANALYTICS.keptInYear({ amount, year: String(period().year), average })
    return avgMonths() > 1
      ? ANALYTICS.keptEach({ amount, period: periodText(), average })
      : ANALYTICS.kept({ amount, period: periodText() })
  }
  const topText = () => {
    const n = topFiveCategories().length
    const said = {
      n: String(n),
      share: formatPercent(topFiveSharePct()),
      amount: wholeMoney(totalExpenses()),
    }
    return isYear()
      ? ANALYTICS.topOfYear(n, said)
      : ANALYTICS.topOfPeriod(n, { ...said, period: periodText() })
  }

  const chartedMonths = createMemo(() =>
    yearMonths().map((m) => ({
      label: m.label,
      name: isYear() ? formatDate(m.ym, 'monthLong') : (m.title ?? m.label),
      income: m.income,
      expense: m.expense,
    }))
  )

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
    const nextTab = ANALYTICS_TABS[nextIndex]!
    setTab(nextTab)
    tabRefs[nextTab]?.focus()
  }

  // The cash flow chart writes every amount to the cent, so its rows add up to its totals as shown.
  // All of the card's amounts have their cents, or none does (cashFlowHasCents). Asked while an
  // amount is drawn, inside the card's own boundary: a memo here would run with every answer, and
  // one it cannot read would take the page down instead of the card.
  const flowHasCents = () => {
    const reply = cashFlowData()
    return reply !== undefined && cashFlowHasCents(reply)
  }
  const flowMoney = (cents: number) => {
    const text = formatCurrency(cents / 100, getLocalCurrency())
    return flowHasCents() ? text : stripZeroCents(text)
  }
  const flowSummary = (reply: CashFlowReply): string => {
    const income = Math.round(reply.income * 100)
    const expense = Math.round(reply.expense * 100)
    if (income === 0 && expense === 0) return ''
    if (income === 0) {
      return ANALYTICS.flowNoIncome({ period: periodText(), spent: flowMoney(expense) })
    }
    return (expense > income ? ANALYTICS.flowOverspent : ANALYTICS.flowKept)({
      income: flowMoney(income),
      spent: flowMoney(expense),
      left: flowMoney(Math.abs(income - expense)),
    })
  }
  const flowMiddleLabel = (reply: CashFlowReply): string => {
    const income = Math.round(reply.income * 100)
    const expense = Math.round(reply.expense * 100)
    return expense > income
      ? ANALYTICS.flowSpending({ amount: flowMoney(expense) })
      : ANALYTICS.flowIncome({ amount: flowMoney(income) })
  }
  /** A source or a category opens its entries for the days the figures count; Kept and From
   * savings, which are income minus spending, open that sum. */
  const openFlowTrace = (item: FlowItem, side: FlowSide) => {
    if (item.kind === 'kept' || item.kind === 'savings') {
      openMetricTrace('kept')
      return
    }
    const none = item.kind === 'uncategorised'
    openPressed(() => (none ? TRACE.noCategory : item.name), item.amount, {
      type: side === 'left' ? 'income' : 'expense',
      ...(none ? { uncategorised: true } : { category: item.name }),
    })
  }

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
          <PageTitle>{PAGES.analytics}</PageTitle>
        </div>

        <div class={shell.periodCtrl} role="group" aria-label={ANALYTICS.selectYear}>
          <button
            type="button"
            class={shell.periodStep}
            aria-label={ANALYTICS.previousYear}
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
            aria-label={ANALYTICS.selectYear}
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
            aria-label={ANALYTICS.nextYear}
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
          <div class={shell.tabPills} role="tablist" aria-label={ANALYTICS.views}>
            <For each={ANALYTICS_TABS}>
              {(id, index) => {
                const active = () => tab() === id
                return (
                  <button
                    ref={(el) => {
                      tabRefs[id] = el
                    }}
                    type="button"
                    role="tab"
                    id={`analytics-tab-${id}`}
                    class={shell.tabPill}
                    classList={{ [shell.tabPillActive]: active() }}
                    aria-selected={active()}
                    aria-controls={`analytics-panel-${id}`}
                    tabIndex={active() ? 0 : -1}
                    data-test-id={`analytics-tab-${id}`}
                    onClick={() => {
                      setTab(id)
                    }}
                    on:keydown={(e) => {
                      handleTabKeyDown(e, index())
                    }}
                  >
                    {ANALYTICS.view(id)}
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
                text={ANALYTICS.scope}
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
            aria-label={ANALYTICS.pickTag}
            value={selectedTagId() === null ? '' : String(selectedTagId())}
            onChange={(e) => {
              const raw = e.currentTarget.value
              setSelectedTagId(raw ? Number(raw) : null)
            }}
          >
            <option value="" selected={selectedTagId() === null}>
              {ANALYTICS.allTags}
            </option>
            <For each={answered(tags) ?? []}>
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
            <span>{ANALYTICS.byTag({ tag: tag().name })}</span>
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
                {ANALYTICS.tagged}
              </button>
              <button
                type="button"
                class={shell.btnSecondary}
                data-test-id="analytics-tag-clear"
                onClick={() => {
                  setSelectedTagId(null)
                }}
              >
                {ANALYTICS.clearTag}
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show
        when={!opening() && (!monthlyRes.loading || hasYearData() || hasVisibleError())}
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
                <h2 class={shell.emptyTitle}>{ANALYTICS.nothing({ period: periodText() })}</h2>
                <p class={shell.emptyCopy}>{ANALYTICS.nothingYet({ period: periodText() })}</p>
                <button
                  type="button"
                  class={shell.btnPrimary}
                  onClick={() => {
                    window.location.hash = '#transactions'
                    setPage('transactions')
                  }}
                >
                  {ANALYTICS.openTransactions}
                </button>
              </section>
            </div>
          }
        >
          <div class={shell.pageGrid}>
            {/* Unified 4-cell KPI strip */}
            <WidgetBoundary
              id="analytics-overview"
              title={ANALYTICS.summary}
              error={monthlyRes.error}
              class={`${shell.c12} ${styles.gridFailure}`}
              onRetry={() => {
                void refetchMonthly()
              }}
            >
              <section
                class={`${shell.kpiStrip} ${shell.cols4} ${shell.c12}`}
                aria-label={ANALYTICS.summary}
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
                      {isYear()
                        ? ANALYTICS.incomeIn({ year: String(period().year) })
                        : TRACE.income}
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
                      {isYear()
                        ? ANALYTICS.expensesIn({ year: String(period().year) })
                        : TRACE.expenses}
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
                    <span class={shell.kpiLabel}>{TRACE.kept}</span>
                    <span class={shell.kpiValue}>{wholeMoney(totalKept())}</span>
                    <span
                      class={shell.kpiSub}
                      classList={{
                        [shell.kpiPos]: (vsPrevYear() ?? 0) > 0,
                        [shell.kpiNeg]: (vsPrevYear() ?? 0) < 0,
                      }}
                    >
                      <Show when={vsPrevYear() !== null} fallback={averageNote(totalKept())}>
                        {ANALYTICS.versus({
                          amount: `${vsPrevYear()! >= 0 ? '+' : ''}${wholeMoney(vsPrevYear()!)}`,
                          period: previousText(),
                        })}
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
                    <span class={shell.kpiLabel}>{TRACE.savingsRate}</span>
                    <span class={shell.kpiValue}>{rateText(savingsRate())}</span>
                    <span class={shell.kpiSub}>
                      {(meetsSavingsTarget(savingsRate())
                        ? ANALYTICS.onTrack
                        : ANALYTICS.belowTarget)({ target: targetText() })}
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
                    title={ANALYTICS.monthly}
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
                        <h2 class={shell.cardTitle}>{ANALYTICS.monthly}</h2>
                      </div>
                      <p class={shell.cardDesc}>
                        {keptText()}
                        {/* A year's chart draws the year itself. */}
                        <Show
                          when={
                            !isYear() &&
                            monthSpanLabel(chartMonths()) !== monthSpanLabel(figuresWindow())
                          }
                        >
                          {' '}
                          {ANALYTICS.chartShows({ months: monthSpanLabel(chartMonths()) })}
                        </Show>
                      </p>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <IncomeExpenseChart
                          sentence={ANALYTICS.monthlyChart({ months: chartText() })}
                          months={chartedMonths()}
                          selected={selectedMonth()}
                          onSelect={setSelectedMonth}
                          testId="analytics-income-expense-chart"
                          selectTestId="analytics-monthly-month"
                        />
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-by-category"
                    title={ANALYTICS.whereItWent}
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
                        <h2 class={shell.cardTitle}>{ANALYTICS.whereItWent}</h2>
                      </div>
                      {/* The total is the months' read: without it there is no share to say. */}
                      <Show when={!monthlyRes.error}>
                        <p class={shell.cardDesc}>{topText()}</p>
                      </Show>
                      <div class={shell.cardBody}>
                        <Show
                          when={rankedCategoryItems().length > 0}
                          fallback={
                            <p class={shell.cardDesc}>
                              {ANALYTICS.noCategorised({ period: periodText() })}
                            </p>
                          }
                        >
                          <RankedBars
                            sentence={ANALYTICS.topChart({ period: periodText() })}
                            items={rankedCategoryItems()}
                            onItemTrace={openCategoryTrace}
                          />
                        </Show>
                      </div>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-heatmap"
                    title={ANALYTICS.daily}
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
                          <h2 class={shell.cardTitle}>
                            {ANALYTICS.dailyIn({ year: String(selectedYear()) })}
                          </h2>
                          <Show when={!isYear()}>
                            <p class={shell.cardDesc}>
                              {ANALYTICS.wholeYears({ year: String(selectedYear()) })}
                            </p>
                          </Show>
                        </div>
                      </div>
                      <div class={shell.cardBody}>
                        <HeatGrid
                          sentence={ANALYTICS.dailyChart({ year: String(selectedYear()) })}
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
                    title={ANALYTICS.netKept}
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
                          <h2 class={shell.cardTitle}>
                            {ANALYTICS.netKeptIn({ months: chartText() })}
                          </h2>
                          <InfoTip
                            text={ANALYTICS.netKeptHow}
                            label={ANALYTICS.about({ title: ANALYTICS.netKept })}
                            testId="analytics-net-kept-info"
                            overhang
                          />
                        </InfoTipRow>
                      </div>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <BarChart
                          sentence={ANALYTICS.netKeptChart({ months: chartText() })}
                          seriesLabel={ANALYTICS.netKeptName}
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
                    title={ANALYTICS.quarterlyRate}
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
                          <h2 class={shell.cardTitle}>{ANALYTICS.quarterlyRate}</h2>
                          <InfoTip
                            text={ANALYTICS.quarterlyRateHow({ target: targetText() })}
                            label={ANALYTICS.about({ title: ANALYTICS.quarterlyRate })}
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
                                      <span class={styles.quarterRate}>{rateText(q.rate)}</span>
                                      <span class={styles.quarterKept}>{wholeMoney(q.kept)}</span>
                                    </span>
                                  </div>
                                  <div class={styles.quarterTrack}>
                                    <div
                                      class={styles.quarterFill}
                                      style={{ width: `${widthPct.toFixed(1)}%` }}
                                    />
                                    <div
                                      class={styles.quarterTarget}
                                      title={ANALYTICS.target({ target: targetText() })}
                                    />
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
                    title={ANALYTICS.quarterly}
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
                        <h2 class={shell.cardTitle}>{ANALYTICS.quarterly}</h2>
                      </div>
                      <div class={`${shell.cardBody} ${shell.scrollXWrap}`}>
                        <table class={shell.dataTable}>
                          <thead>
                            <tr>
                              <th>{ANALYTICS.quarter}</th>
                              <th class={shell.numCell}>{TRACE.income}</th>
                              <th class={shell.numCell}>{TRACE.expenses}</th>
                              <th class={shell.numCell}>{TRACE.kept}</th>
                              <th class={shell.numCell}>{TRACE.savingsRate}</th>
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
                                  <td class={shell.numCell}>{rateText(q.rate)}</td>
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
                    title={ANALYTICS.flow}
                    error={cashFlowRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchCashFlow()
                    }}
                  >
                    <section
                      class={`${shell.card} ${shell.c12}`}
                      data-test-id="analytics-flow-card"
                      data-tour="analytics-sankey"
                    >
                      <div class={shell.cardHead}>
                        <h2 class={shell.cardTitle}>
                          {ANALYTICS.flowIn({ period: periodText() })}
                        </h2>
                      </div>
                      <Show
                        when={cashFlowData()}
                        fallback={<p class={shell.cardDesc}>{ANALYTICS.flowLoading}</p>}
                      >
                        {(reply) => (
                          <>
                            <p class={shell.cardDesc} data-test-id="analytics-flow-summary">
                              {flowSummary(reply())}
                            </p>
                            <div class={shell.cardBody}>
                              <Show
                                when={reply().income > 0 || reply().expense > 0}
                                fallback={
                                  <p class={shell.cardDesc}>
                                    {ANALYTICS.noFlow({ period: periodText() })}
                                  </p>
                                }
                              >
                                <CashFlowChart
                                  reply={reply()}
                                  periodText={periodText()}
                                  money={flowMoney}
                                  middleLabel={flowMiddleLabel(reply())}
                                  onOpen={openFlowTrace}
                                />
                              </Show>
                            </div>
                          </>
                        )}
                      </Show>
                    </section>
                  </WidgetBoundary>

                  <WidgetBoundary
                    id="analytics-flow-heatmap"
                    title={ANALYTICS.daily}
                    error={heatmapRes.error}
                    class={`${shell.c12} ${styles.gridFailure}`}
                    onRetry={() => {
                      void refetchHeatmap()
                    }}
                  >
                    <section class={`${shell.card} ${shell.c12}`}>
                      <div class={shell.cardHead}>
                        <div>
                          <h2 class={shell.cardTitle}>
                            {ANALYTICS.dailyIn({ year: String(selectedYear()) })}
                          </h2>
                          <Show when={!isYear()}>
                            <p class={shell.cardDesc}>
                              {ANALYTICS.wholeYears({ year: String(selectedYear()) })}
                            </p>
                          </Show>
                        </div>
                      </div>
                      <div class={shell.cardBody}>
                        <HeatGrid
                          sentence={ANALYTICS.dailyChart({ year: String(selectedYear()) })}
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
                  {ANALYTICS.day({ date: formatDate(dateIso()) })}
                </h2>
                <button
                  type="button"
                  class={shell.modalClose}
                  aria-label={ANALYTICS.closeDay}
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
                <TotalsOnlyNote id="analytics-day-totals-only" title={ANALYTICS.dayEntries} />
              </Show>

              {/* On a profile known to be totals only, TotalsOnlyNote above already says why; a
                  refusal from the day's read would say it a second time. */}
              <Show when={!activeIsTotalsOnly() && dayError()}>
                {(failed) => (
                  <p class={styles.dayNote} data-test-id="analytics-day-note">
                    {describeFailure(failed().error).message}
                  </p>
                )}
              </Show>

              <Show when={dayLoading()}>
                <p class={styles.dayNote}>{ANALYTICS.dayLoading}</p>
              </Show>

              <Show
                when={
                  !activeIsTotalsOnly() && !dayLoading() && !dayError() && dayRows().length === 0
                }
              >
                <p class={styles.dayNote}>
                  {ANALYTICS.dayNothing({ date: formatDate(dateIso()) })}
                </p>
              </Show>

              <Show when={dayRows().length > 0}>
                <div class={styles.dayList}>
                  <For each={dayRows()}>
                    {(tx) => (
                      <div class={styles.dayRow}>
                        <div class={styles.dayRowCopy}>
                          <span class={styles.dayRowTitle}>
                            {tx.description || tx.category_name || ANALYTICS.expense}
                          </span>
                          <span class={styles.dayRowSub}>
                            {tx.category_name || TRACE.noCategory}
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

              {/* The cross closes it: the one button is what a day is opened for. */}
              <Show when={!activeIsTotalsOnly()}>
                <div class={shell.modalFooter}>
                  <button
                    type="button"
                    class={shell.btnPrimary}
                    onClick={() => {
                      openDayInTransactions(dateIso())
                    }}
                  >
                    {TRACE.open}
                  </button>
                </div>
              </Show>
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
