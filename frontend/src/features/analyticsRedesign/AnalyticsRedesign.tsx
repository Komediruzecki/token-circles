/**
 * Redesigned Analytics page (behind core/redesignGate.ts in router.tsx).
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
import { parseTagIdParam } from '../../../../shared/tagFilter'
import { buildTransactionFilterHash } from '../../../../shared/transactionFilterUrl'
import { getCategorySvg } from '../../components/CategoryIcon'
import {
  BarChart,
  ChartFrame,
  ChartTooltip,
  formatAxisAmount,
  HeatGrid,
  niceScale,
  RankedBars,
  scaleX,
  scaleY,
} from '../../components/charts'
import DataScopeInfo from '../../components/DataScopeInfo'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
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
import { localToday, MONTH_NAMES, MONTH_NAMES_SHORT } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import { useStickyHeader } from '../redesignShell/useStickyHeader'
import styles from './AnalyticsRedesign.module.css'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { HeatDay, RankedBarItem, TooltipEntry } from '../../components/charts'
import type { CalcTrace } from '../../components/TraceDrawer'
import type { Transaction } from '../../types/models'

type AnalyticsTab = 'overview' | 'trends' | 'flow'

interface MonthlyStatsRow {
  month: string
  income: number
  expense: number
}

interface CategoryTrendsRow {
  category: string
  category_name?: string
  color?: string
  data: number[]
}

interface CategoryTrendsResponse {
  labels: string[]
  datasets: CategoryTrendsRow[]
  dataScope?: DataScopeSummary
}

interface HeatmapResponse {
  dates: Record<string, number>
  dataScope?: DataScopeSummary
}

interface YearMonthPoint {
  index: number
  label: string
  ym: string
  income: number
  expense: number
  kept: number
}

const ANALYTICS_TABS: readonly { id: AnalyticsTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'trends', label: 'Trends' },
  { id: 'flow', label: 'Flow & Heatmap' },
]

const wholeMoney = (amount: number) =>
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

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
  const [selectedYear, setSelectedYear] = createSignal<number>(
    period().year || Number(localToday().slice(0, 4))
  )
  const [selectedMonth, setSelectedMonth] = createSignal<number>(
    period().month ?? new Date().getMonth()
  )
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

  // Keep selectedYear and selectedMonth aligned when user picks from global period store
  createEffect(() => {
    const p = period()
    if (p.mode === 'month' || p.mode === 'year') {
      setSelectedYear(p.year)
    }
    if (p.mode === 'month' && p.month !== undefined) {
      setSelectedMonth(p.month)
    }
  })

  createEffect(() => {
    void selectedYear()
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

  const buildQuerySuffix = (inc: boolean, tagId: number | null) => {
    const parts: string[] = []
    if (inc) parts.push('include_excluded=1')
    if (tagId !== null) parts.push(`tagId=${tagId}`)
    return parts.length > 0 ? `&${parts.join('&')}` : ''
  }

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
      year: selectedYear(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ year, inc, tagId }) => {
      const now = new Date()
      const monthsNeeded = (now.getFullYear() - (year - 1)) * 12 + now.getMonth() + 1
      const months = Math.max(24, monthsNeeded)
      const suffix = buildQuerySuffix(inc, tagId)
      const data = await withinTime(
        apiHouseholdGet<MonthlyStatsRow[]>(`/api/stats/monthly?months=${months}${suffix}`)
      )
      return Array.isArray(data) ? data : []
    }
  )

  const [expenseCatsRes, { refetch: refetchExpenseCats }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      year: selectedYear(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ year, inc, tagId }) => {
      const suffix = buildQuerySuffix(inc, tagId)
      return withinTime(
        apiHouseholdGet<CategoryTrendsResponse>(
          `/api/analytics/category-trends?type=expense&year=${year}${suffix}`
        )
      )
    }
  )

  const [incomeCatsRes, { refetch: refetchIncomeCats }] = createResource(
    gatedSource('analytics', () => ({
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      year: selectedYear(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ year, inc, tagId }) => {
      const suffix = buildQuerySuffix(inc, tagId)
      return withinTime(
        apiHouseholdGet<CategoryTrendsResponse>(
          `/api/analytics/category-trends?type=income&year=${year}${suffix}`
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
      const suffix = buildQuerySuffix(inc, tagId)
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

  const availableYears = createMemo(() => {
    const raw = yearsData.latest ?? []
    const cur = selectedYear()
    const set = new Set<number>([...raw, cur])
    return [...set].sort((a, b) => a - b)
  })

  const canStepPrev = () => {
    const yrs = availableYears()
    return yrs.length > 1 && selectedYear() > yrs[0]!
  }
  const canStepNext = () => {
    const yrs = availableYears()
    return yrs.length > 1 && selectedYear() < yrs[yrs.length - 1]!
  }

  const stepYear = (delta: -1 | 1) => {
    const yrs = availableYears()
    const idx = yrs.indexOf(selectedYear())
    const next = yrs[idx + delta]
    if (next !== undefined) {
      setSelectedYear(next)
      setPeriod({ mode: 'year', year: next })
    }
  }

  const activeTag = createMemo(() => {
    const tid = selectedTagId()
    if (tid === null) return null
    return (tags.latest ?? []).find((t) => t.id === tid) ?? null
  })

  // 12-month series for selected year and previous year
  const yearMonths = createMemo<YearMonthPoint[]>(() => {
    const y = selectedYear()
    const rows = monthlyRows()
    const byYm = new Map<string, MonthlyStatsRow>()
    for (const r of rows) byYm.set(r.month.slice(0, 7), r)
    return MONTH_NAMES_SHORT.map((label, i) => {
      const ym = `${y}-${String(i + 1).padStart(2, '0')}`
      const hit = byYm.get(ym)
      const income = hit?.income ?? 0
      const expense = hit?.expense ?? 0
      return { index: i, label, ym, income, expense, kept: income - expense }
    })
  })

  const prevYearKept = createMemo<number | null>(() => {
    const prevY = selectedYear() - 1
    const rows = monthlyRows().filter((r) => r.month.startsWith(`${prevY}-`))
    if (rows.length === 0) return null
    return rows.reduce((sum, r) => sum + ((r.income ?? 0) - (r.expense ?? 0)), 0)
  })

  const totalIncome = createMemo(() => yearMonths().reduce((s, m) => s + m.income, 0))
  const totalExpenses = createMemo(() => yearMonths().reduce((s, m) => s + m.expense, 0))
  const totalKept = createMemo(() => totalIncome() - totalExpenses())
  const savingsRate = createMemo(() =>
    totalIncome() > 0 ? (totalKept() / totalIncome()) * 100 : 0
  )
  const vsPrevYear = createMemo(() => {
    const prev = prevYearKept()
    return prev === null ? null : totalKept() - prev
  })

  const topCategories = createMemo(() => {
    const datasets = expenseCatsData()?.datasets ?? []
    return datasets
      .map((ds) => ({
        name: ds.category_name || ds.category || 'Uncategorized',
        amount: ds.data.reduce((s, v) => s + (v || 0), 0),
      }))
      .filter((row) => row.amount > 0)
      .sort((a, b) => b.amount - a.amount)
  })

  const hasYearData = createMemo(
    () =>
      totalIncome() > 0 ||
      totalExpenses() > 0 ||
      topCategories().length > 0 ||
      Object.keys(heatmapData()?.dates ?? {}).length > 0
  )

  const topFiveCategories = createMemo(() => topCategories().slice(0, 5))
  const topFiveSharePct = createMemo(() => {
    const exp = totalExpenses()
    if (exp <= 0) return 0
    const sum = topFiveCategories().reduce((s, c) => s + c.amount, 0)
    return Math.min(100, Math.round((sum / exp) * 100))
  })

  const rankedCategoryItems = createMemo<RankedBarItem[]>(() =>
    topFiveCategories().map((cat) => ({
      id: cat.name,
      label: cat.name,
      amount: cat.amount,
      icon: getCategorySvg(cat.name, 16),
    }))
  )

  const heatDays = createMemo<HeatDay[]>(() => {
    const dates = heatmapData()?.dates ?? {}
    return Object.entries(dates).map(([date, amount]) => ({ date, amount: amount || 0 }))
  })

  const quarters = createMemo(() => {
    const ms = yearMonths()
    const y = selectedYear()
    return [0, 1, 2, 3].map((q) => {
      const slice = ms.slice(q * 3, q * 3 + 3)
      const income = slice.reduce((s, m) => s + m.income, 0)
      const expense = slice.reduce((s, m) => s + m.expense, 0)
      const kept = income - expense
      const rate = income > 0 ? (kept / income) * 100 : 0
      return { label: `Q${q + 1} ${y}`, income, expense, kept, rate }
    })
  })

  const incomeSources = createMemo(() => {
    const datasets = incomeCatsData()?.datasets ?? []
    const rows = datasets
      .map((ds) => ({
        name: ds.category_name || ds.category || 'Income',
        amount: ds.data.reduce((s, v) => s + (v || 0), 0),
      }))
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    if (rows.length > 0) return rows.slice(0, 4)
    if (totalIncome() > 0) return [{ name: 'Total income', amount: totalIncome() }]
    return []
  })

  const dataScope = createMemo(
    () => expenseCatsData()?.dataScope ?? heatmapData()?.dataScope ?? undefined
  )

  // Trace drawer helpers
  const openMetricTrace = (metric: 'income' | 'expense' | 'kept' | 'rate') => {
    const y = selectedYear()
    const from = `${y}-01-01`
    const to = `${y}-12-31`
    const inc = totalIncome()
    const exp = totalExpenses()
    const kept = totalKept()
    const rate = savingsRate()
    const tagId = selectedTagId()
    const map: Record<typeof metric, CalcTrace> = {
      income: {
        title: `Income (${y})`,
        subtitle: formatCurrency(inc, getLocalCurrency()),
        formula: 'Sum of income transactions across all 12 months',
        inputs: [
          { label: 'Annual income', value: formatCurrency(inc, getLocalCurrency()) },
          { label: 'Monthly average', value: wholeMoney(inc / 12) },
        ],
        scope: [String(y)],
        breakdown: yearMonths()
          .filter((m) => m.income > 0)
          .map((m) => ({ label: `${m.label} ${y}`, value: wholeMoney(m.income) })),
        filter: { type: 'income', from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      expense: {
        title: `Expenses (${y})`,
        subtitle: formatCurrency(exp, getLocalCurrency()),
        formula: 'Sum of expense transactions across all 12 months',
        inputs: [
          { label: 'Annual expenses', value: formatCurrency(exp, getLocalCurrency()) },
          { label: 'Monthly average', value: wholeMoney(exp / 12) },
        ],
        scope: [String(y)],
        breakdown: topCategories()
          .slice(0, 8)
          .map((c) => ({ label: c.name, value: wholeMoney(c.amount) })),
        filter: { type: 'expense', from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      kept: {
        title: `Kept (${y})`,
        subtitle: formatCurrency(kept, getLocalCurrency()),
        formula: 'Annual income minus annual expenses',
        inputs: [
          { label: 'Income', value: wholeMoney(inc) },
          { label: 'Expenses', value: wholeMoney(exp) },
        ],
        scope: [String(y)],
        breakdown: [
          { label: 'Income', value: wholeMoney(inc) },
          { label: 'Expenses', value: `-${wholeMoney(exp)}` },
        ],
        filter: { from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
      rate: {
        title: `Savings rate (${y})`,
        subtitle: `${rate.toFixed(1)}%`,
        formula: '(Annual income - Annual expenses) / Annual income',
        inputs: [
          { label: 'Kept', value: wholeMoney(kept) },
          { label: 'Income', value: wholeMoney(inc) },
        ],
        scope: [String(y)],
        filter: { from, to, tagIds: tagId !== null ? [tagId] : undefined },
      },
    }
    setTrace(map[metric])
  }

  const openCategoryTrace = (item: RankedBarItem) => {
    const y = selectedYear()
    setTrace({
      title: `${item.label} (${y})`,
      subtitle: formatCurrency(item.amount, getLocalCurrency()),
      formula: 'Sum of expenses in this category for the selected year',
      inputs: [{ label: 'Category total', value: formatCurrency(item.amount, getLocalCurrency()) }],
      scope: [String(y)],
      filter: {
        type: 'expense',
        category: item.label,
        from: `${y}-01-01`,
        to: `${y}-12-31`,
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
    if (activeIsTotalsOnly()) {
      setDayNote('Individual entries are hidden on a Totals only profile.')
      return
    }
    setDayLoading(true)
    try {
      const tagQ = selectedTagId() !== null ? `&tag=${selectedTagId()}` : ''
      const res = await apiHouseholdGet<Transaction[] | { rows: Transaction[] }>(
        `/api/transactions?startDate=${day.date}&endDate=${day.date}&type=expense${tagQ}&limit=25`
      )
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
  const LINE_W = 620
  const LINE_H = 228
  const LINE_PAD = { top: 20, right: 86, bottom: 28, left: 60 }
  const linePlotW = LINE_W - LINE_PAD.left - LINE_PAD.right
  const linePlotH = LINE_H - LINE_PAD.top - LINE_PAD.bottom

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
    const rightX = LINE_PAD.left + linePlotW
    const bottomY = LINE_PAD.top + linePlotH
    return ms.map((m, i) => ({
      m,
      x: scaleX(i, ms.length, LINE_PAD.left, rightX),
      incY: scaleY(m.income, s.min, s.max, LINE_PAD.top, bottomY),
      expY: scaleY(m.expense, s.min, s.max, LINE_PAD.top, bottomY),
    }))
  })

  const lineEndLabels = createMemo(() => {
    const pts = lineCoords()
    const last = pts[pts.length - 1]
    if (!last) return null
    let incY = last.incY
    let expY = last.expY
    if (Math.abs(expY - incY) < 30) {
      if (incY <= expY) {
        incY -= 14
        expY += 14
      } else {
        expY -= 14
        incY += 14
      }
    }
    return { x: last.x + 10, incY, expY, inc: last.m.income, exp: last.m.expense }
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
  const flowModel = createMemo(() => {
    const W = 920
    const H = 264
    const leftX = 160
    const midX = 400
    const rightX = 660
    const nodeW = 14
    const topPad = 24
    const usableH = H - 42
    const gap = 8

    const total = Math.max(1, totalIncome())
    const srcs = incomeSources()
    const topExp = topFiveCategories()
    const topExpSum = topExp.reduce((s, c) => s + c.amount, 0)
    const otherExp = Math.max(0, totalExpenses() - topExpSum)
    const kept = Math.max(0, totalKept())

    const sinks: Array<{ name: string; amount: number; kept: boolean }> = [
      ...topExp.map((c) => ({ name: c.name, amount: c.amount, kept: false })),
      ...(otherExp > 0 ? [{ name: 'Other spending', amount: otherExp, kept: false }] : []),
      ...(kept > 0 ? [{ name: 'Kept (savings)', amount: kept, kept: true }] : []),
    ]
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
  })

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
            value={String(selectedYear())}
            onChange={(e) => {
              const next = Number(e.currentTarget.value)
              if (Number.isFinite(next)) {
                setSelectedYear(next)
                setPeriod({ mode: 'year', year: next })
              }
            }}
          >
            <For each={[...availableYears()].reverse()}>
              {(yr) => (
                <option value={String(yr)} selected={selectedYear() === yr}>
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
                  const y = selectedYear()
                  window.location.hash = buildTransactionFilterHash({
                    tagIds: [tag().id],
                    from: `${y}-01-01`,
                    to: `${y}-12-31`,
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
                <h2 class={shell.emptyTitle}>No analytics data for {selectedYear()}</h2>
                <p class={shell.emptyCopy}>
                  Record or import transactions for {selectedYear()} to see monthly income, spending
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
                    <span class={shell.kpiLabel}>Income ({selectedYear()})</span>
                    <span class={`${shell.kpiValue} ${shell.kpiIncome}`}>
                      {wholeMoney(totalIncome())}
                    </span>
                    <span class={shell.kpiSub}>{wholeMoney(totalIncome() / 12)} / mo avg</span>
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
                    <span class={shell.kpiLabel}>Expenses ({selectedYear()})</span>
                    <span class={`${shell.kpiValue} ${shell.kpiExpense}`}>
                      {wholeMoney(totalExpenses())}
                    </span>
                    <span class={shell.kpiSub}>{wholeMoney(totalExpenses() / 12)} / mo avg</span>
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
                      <Show
                        when={vsPrevYear() !== null}
                        fallback={`${wholeMoney(totalKept() / 12)} / mo avg`}
                      >
                        {`${vsPrevYear()! >= 0 ? '+' : ''}${wholeMoney(vsPrevYear()!)} vs ${selectedYear() - 1}`}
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
                      Target 20% · {savingsRate() >= 20 ? 'on track' : 'below target'}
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
                            if (Number.isInteger(idx) && idx >= 0 && idx < 12) {
                              setSelectedMonth(idx)
                              setLineHover(idx)
                            }
                          }}
                        >
                          <For each={MONTH_NAMES}>
                            {(monthName, idx) => (
                              <option value={String(idx())} selected={selectedMonth() === idx()}>
                                {monthName}
                              </option>
                            )}
                          </For>
                        </select>
                      </div>
                      <p class={shell.cardDesc}>
                        You kept {wholeMoney(totalKept())} across 12 months in {selectedYear()},
                        averaging {wholeMoney(totalKept() / 12)} a month.
                      </p>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <ChartFrame
                          sentence={`Monthly income versus expenses for ${selectedYear()}`}
                          testId="analytics-income-expense-chart"
                        >
                          <svg
                            class={styles.chartSvg}
                            viewBox={`0 0 ${LINE_W} ${LINE_H}`}
                            role="img"
                            aria-label={`Monthly income versus expenses for ${selectedYear()}`}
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
                                    LINE_PAD.top,
                                    LINE_PAD.top + linePlotH
                                  )
                                return (
                                  <>
                                    <line
                                      x1={LINE_PAD.left}
                                      y1={y()}
                                      x2={LINE_W - LINE_PAD.right}
                                      y2={y()}
                                      class={styles.gridLine}
                                    />
                                    <text
                                      x={LINE_PAD.left - 8}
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
                              {(pt) => (
                                <text
                                  x={pt.x}
                                  y={LINE_H - 6}
                                  text-anchor="middle"
                                  class={styles.axisText}
                                >
                                  {pt.m.label}
                                </text>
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
                                  <circle cx={pt.x} cy={pt.incY} r={3.2} class={styles.incomeDot} />
                                  <circle
                                    cx={pt.x}
                                    cy={pt.expY}
                                    r={3.2}
                                    class={styles.expenseDot}
                                  />
                                  <rect
                                    x={pt.x - linePlotW / 24}
                                    y={LINE_PAD.top}
                                    width={linePlotW / 12}
                                    height={linePlotH}
                                    class={styles.hitCol}
                                    tabIndex={0}
                                    aria-label={`${pt.m.label} ${selectedYear()}: Income ${wholeMoney(pt.m.income)}, Expenses ${wholeMoney(pt.m.expense)}`}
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
                                <>
                                  <text x={lbl().x} y={lbl().incY - 2} class={styles.endLabelMuted}>
                                    Income
                                  </text>
                                  <text
                                    x={lbl().x}
                                    y={lbl().incY + 13}
                                    class={styles.endLabelIncome}
                                  >
                                    {wholeMoney(lbl().inc)}
                                  </text>
                                  <text x={lbl().x} y={lbl().expY - 2} class={styles.endLabelMuted}>
                                    Expenses
                                  </text>
                                  <text
                                    x={lbl().x}
                                    y={lbl().expY + 13}
                                    class={styles.endLabelExpense}
                                  >
                                    {wholeMoney(lbl().exp)}
                                  </text>
                                </>
                              )}
                            </Show>
                          </svg>

                          <Show when={hoveredLinePt()}>
                            {(pt) => (
                              <ChartTooltip
                                visible={true}
                                xPercent={(pt().x / LINE_W) * 100}
                                yPercent={(Math.min(pt().incY, pt().expY) / LINE_H) * 100}
                                title={`${pt().m.label} ${selectedYear()}`}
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
                        of your {wholeMoney(totalExpenses())} annual spending.
                      </p>
                      <div class={shell.cardBody}>
                        <Show
                          when={rankedCategoryItems().length > 0}
                          fallback={
                            <p class={shell.cardDesc}>
                              No categorized spending recorded in {selectedYear()}.
                            </p>
                          }
                        >
                          <RankedBars
                            sentence={`Top spending categories in ${selectedYear()}`}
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
                          <p class={shell.cardDesc}>
                            Daily spending intensity across {selectedYear()}. Select any day to
                            inspect its entries.
                          </p>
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
                        <h2 class={shell.cardTitle}>Monthly net kept, {selectedYear()}</h2>
                      </div>
                      <p class={shell.cardDesc}>
                        Positive months sit above zero in neutral ink; deficit months drop below.
                      </p>
                      <div class={`${shell.cardBody} ${shell.chartWrap}`}>
                        <BarChart
                          sentence={`Monthly net kept across ${selectedYear()}`}
                          seriesLabel="Net kept"
                          tone="ink"
                          bars={yearMonths().map((m) => ({
                            label: m.label,
                            value: m.kept,
                            tooltipTitle: `${m.label} ${selectedYear()}`,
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
                        <h2 class={shell.cardTitle}>Quarterly savings rate</h2>
                      </div>
                      <p class={shell.cardDesc}>
                        Dashed guide marks your 20% savings target across each quarter.
                      </p>
                      <div class={shell.cardBody}>
                        <div class={styles.quarterList}>
                          <For each={quarters()}>
                            {(q) => {
                              const widthPct = Math.max(
                                2,
                                Math.min(100, (Math.max(0, q.rate) / 40) * 100)
                              )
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
                        <h2 class={shell.cardTitle}>Cash flow, {selectedYear()}</h2>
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
                            <p class={shell.cardDesc}>No cash-flow activity in {selectedYear()}.</p>
                          }
                        >
                          <div class={styles.flowFrameWrap}>
                            <ChartFrame
                              sentence={`Cash flow for ${selectedYear()} from income into spending categories and savings`}
                              testId="analytics-flow-svg"
                            >
                              <svg
                                class={styles.flowSvg}
                                viewBox={`0 0 ${flowModel().W} ${flowModel().H}`}
                                role="img"
                                aria-label={`Cash flow for ${selectedYear()}`}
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
                          <p class={shell.cardDesc}>
                            Daily spending intensity across {selectedYear()}. Select any day to
                            inspect its entries.
                          </p>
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

              <Show when={dayNote()}>
                {(note) => (
                  <p class={styles.dayNote} data-test-id="analytics-day-note">
                    {note()}
                  </p>
                )}
              </Show>

              <Show when={dayLoading()}>
                <p class={styles.dayNote}>Loading entries...</p>
              </Show>

              <Show when={!dayLoading() && !dayNote() && dayRows().length === 0}>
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
