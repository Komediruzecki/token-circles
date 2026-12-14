/**
 * Analytics Component - EARS Specification
 *
 * GIVEN: A user is on the Analytics page
 * WHEN: The page loads
 * THEN: The header displays "Analytics" and shows category breakdown and savings rate
 *
 * GIVEN: A user views the category breakdown
 * WHEN: They select the "Category Trends" chart
 * THEN: A doughnut chart displays expense breakdown by category with percentages
 *
 * GIVEN: A user views monthly trends
 * WHEN: They switch to "Monthly Trends" chart
 * THEN: A bar chart shows income vs expenses for each month
 *
 * GIVEN: A user has recent transactions
 * WHEN: They view the analytics page
 * THEN: The recent transactions list displays the last 5 transactions
 *
 * GIVEN: A user views the savings rate
 * WHEN: They look at the analytics page
 * THEN: The savings rate is calculated and displayed as a percentage
 */

/**
 * Analytics Component
 * Visualizes financial data with charts and insights
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  Show,
} from 'solid-js'
import { daysOfWeek, weeksOfMonth, weeksOfYear } from '../../../shared/calendarWeeks'
import { formatDate, monthName, MONTHS_LONG } from '../../../shared/dateFormat'
import { parseTagIdParam } from '../../../shared/tagFilter'
import { buildTransactionFilterHash } from '../../../shared/transactionFilterUrl'
import Chart from '../components/Chart'
import { compactLegendLabels, mobileXTicks } from '../components/chartMobile'
import D3HeatmapChart from '../components/D3HeatmapChart'
import CategoryOrbits from '../components/Dashboard/CategoryOrbits'
import DataScopeInfo from '../components/DataScopeInfo'
import ExportChartButton from '../components/ExportChartButton'
import InfoTip from '../components/InfoTip'
import OrbitalDivider from '../components/OrbitalDivider'
import SankeyChart from '../components/SankeyChart'
import SectionRail from '../components/SectionRail'
import TraceDrawer from '../components/TraceDrawer'
import { TotalsOnlyNote, WidgetBoundary } from '../components/WidgetBoundary'
import { Writable } from '../components/WriteGate'
import { api, formatCurrency } from '../core/api'
import { apiHouseholdGet, listRows } from '../core/api'
import { householdProfileIds } from '../core/apiProfileScope'
import { getProfileVersion, useAppState } from '../core/appStore'
import { entityVersion } from '../core/dataVersions'
import { setHashParam } from '../core/hashRoute'
import { describeFailure, withinTime } from '../core/loadFailure'
import { gatedSource, refetchOnActive } from '../core/pageVisibility'
import { usePeriod } from '../core/periodStore'
import { activeIsTotalsOnly } from '../core/profileAccess'
import { theme } from '../core/theme'
import { downloadBlob } from '../utils/chartExport'
import { useTraceTrigger } from '../utils/useTraceTrigger'
import styles from './AnalyticsPage.module.css'
import type { Chart as ChartJS } from 'chart.js'
import type { DataScopeSummary } from '../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { ChartElementHit } from '../components/Chart'
import type { CategoryOrbitSelection } from '../components/Dashboard/CategoryOrbits'
import type { SankeyNodeHit } from '../components/SankeyChart'
import type { CalcTrace, TraceBreakdownItem } from '../components/TraceDrawer'
import type { SankeyData, Transaction } from '../types/models'

interface CategoryTrendsRow {
  category: string
  category_name?: string
  color?: string
  data: number[]
}

interface MonthlyStatsRow {
  month: string
  income: number
  expense: number
}

interface WeekData {
  week: number
  label: string
  income: number
  expense: number
}

interface SankeyResponse {
  nodes: SankeyData['nodes']
  links: SankeyData['links']
  /** False when the month has spending but no budgets (diagram uses spending as the budget). */
  hasBudgets?: boolean
  dataScope?: DataScopeSummary
}

interface CategoryTrendsResponse {
  labels: string[]
  datasets: CategoryTrendsRow[]
  numDays?: number
  dataScope?: DataScopeSummary
}

interface HeatmapResponse {
  dates: Record<string, number>
  dataScope?: DataScopeSummary
}

export default function Analytics() {
  const state = useAppState()
  const { period } = usePeriod()

  // ── Signals used by resources (declared first to avoid forward references) ──
  const [categoryType, setCategoryType] = createSignal<'expense' | 'income'>('expense')
  const [stackedYear, setStackedYear] = createSignal(new Date().getFullYear())
  const [includeExcluded, setIncludeExcluded] = createSignal(false)
  const toggleIncludeExcluded = () => setIncludeExcluded((v) => !v)
  const selectedProfileNames = createMemo(() => {
    void getProfileVersion()
    const ids = householdProfileIds()
    return ids
      .map((id) => state.profiles.find((p) => p.id === id)?.name)
      .filter((name): name is string => Boolean(name))
  })

  const readHashTagId = (): number | null => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    if (q < 0 || raw.slice(0, q) !== 'analytics') return null
    const params = new URLSearchParams(raw.slice(q + 1))
    return parseTagIdParam(params.get('tag') ?? params.get('tagId'))
  }
  const [selectedTagId, setSelectedTagId] = createSignal<number | null>(readHashTagId())
  // The tag joins whatever else the address holds, the period beside it
  // (`#analytics?period=2026&tag=3`); `tagId`, which an older link may carry, gives way to it.
  const syncAnalyticsTagHash = (id: number | null) => {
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
    // A link to the page alone (the menu's `#analytics`) leaves the filter on: put it back on the
    // address, as the period store does for the period, so a reload keeps it.
    syncAnalyticsTagHash(selectedTagId())
  }
  window.addEventListener('hashchange', onHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', onHashChange)
  })
  createEffect(() => {
    syncAnalyticsTagHash(selectedTagId())
  })

  const [tagsResource] = createResource(
    gatedSource('analytics', () => [state.profileVersion, entityVersion('tags')].join('|')),
    async () => api.getTags().catch(() => [] as { id: number; name: string; color: string }[])
  )
  const tags = () => tagsResource.latest ?? []
  const activeTag = createMemo(() => tags().find((t) => t.id === selectedTagId()) ?? null)
  createEffect(() => {
    const id = selectedTagId()
    if (id !== null && tagsResource.latest && !tagsResource.latest.some((t) => t.id === id)) {
      setSelectedTagId(null)
    }
  })

  // The page-level trends year follows the global focus period; the per-chart
  // selectors below (heatmap, sankey, compare, monthly) keep their own local year.
  createEffect(() => {
    setStackedYear(period().year)
  })

  // ── Resources (declarative data fetching, race-condition safe) ──────────
  const [analyticsData, { refetch: refetchAnalytics }] = createResource(
    // Gated on visibility: period (→ stackedYear), profile and data changes refetch now only
    // while Analytics is visible; hidden, it is deferred and refetched once on show. Every
    // write that moves spending reaches `analytics` through the fan-out table.
    gatedSource('analytics', () => ({
      year: stackedYear(),
      type: categoryType(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
      pv: state.profileVersion,
      v: entityVersion('analytics'),
    })),
    async ({ year, type, inc, tagId }) => {
      const now = new Date()
      const monthsNeeded = (now.getFullYear() - year) * 12 + now.getMonth() + 1
      const months = Math.max(24, monthsNeeded)
      const excl = inc ? '&include_excluded=1' : ''
      const tagQ = tagId ? `&tagId=${tagId}` : ''
      // Aggregates only, so a profile its owner shares as totals only reads all of them too.
      // The scope note's summary is optional: failed or slow, the sections go without it.
      const [categoryRes, monthlyRes, summaryRes] = await Promise.all([
        withinTime(
          apiHouseholdGet<{ datasets: CategoryTrendsRow[]; dataScope?: DataScopeSummary }>(
            `/api/analytics/category-trends?type=${type}&year=${year}${excl}${tagQ}`
          )
        ),
        withinTime(
          apiHouseholdGet<MonthlyStatsRow[]>(`/api/stats/monthly?months=${months}${excl}${tagQ}`)
        ),
        withinTime(
          apiHouseholdGet<{ dataScope?: DataScopeSummary }>(
            `/api/dashboard/summary?year=${year}${excl}${tagQ}`
          )
        ).catch(() => ({ dataScope: undefined })),
      ])

      const byCategory = (categoryRes.datasets || []).slice(0, 10).map((d, i) => {
        const dataArr = d.data || []
        const total = dataArr.reduce((a: number, b: number) => a + b, 0)
        return {
          category_id: i,
          category_name: (d.category as string) || (d.category_name as string) || 'Unknown',
          category_color: d.color,
          amount: total,
        }
      })

      const byMonth = Array.isArray(monthlyRes)
        ? monthlyRes
            .filter((m) => m.month.startsWith(String(year)))
            .map((m) => ({
              month: m.month,
              income: m.income || 0,
              expense: m.expense || 0,
            }))
        : []

      const totalInc = byMonth.reduce((s, m) => s + m.income, 0)
      const totalExp = byMonth.reduce((s, m) => s + m.expense, 0)
      return {
        byCategory,
        byMonth,
        savingsRate: totalInc > 0 ? ((totalInc - totalExp) / totalInc) * 100 : 0,
        recentTransactions: [] as Transaction[],
        dataScope: summaryRes?.dataScope ?? categoryRes.dataScope ?? null,
      }
    }
  )

  // Loading until the first answer. `.latest` keeps the previous value during a refetch and never
  // re-triggers the page-level <Suspense>, so period/profile changes update in place instead of
  // flashing the fallback.
  const loading = () => analyticsData.state === 'unresolved' || analyticsData.state === 'pending'
  // A failed load does not stop the page. Reading `data()` throws it, and every section built
  // from it reads it inside its own WidgetBoundary, so each of those shows the failure in its own
  // place while the charts with their own loads still render. Readers outside a section use
  // `dataOrNull`.
  const data = () => analyticsData.latest ?? null
  const dataOrNull = () => {
    try {
      return data()
    } catch {
      return null
    }
  }

  createEffect(() => {
    if (analyticsData.error) console.error('Failed to load analytics', analyticsData.error)
  })

  const [heatmapYear, setHeatmapYear] = createSignal(new Date().getFullYear())
  const chartColors = () => theme.getChartColors()
  const [heatmapType, setHeatmapType] = createSignal<'income' | 'expense'>('expense')
  const [heatmapData, setHeatmapData] = createSignal<Map<string, number>>(new Map())
  const [heatmapScope, setHeatmapScope] = createSignal<DataScopeSummary | null>(null)
  const [sankeyYear, setSankeyYear] = createSignal(
    new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear()
  )
  const [sankeyMonth, setSankeyMonth] = createSignal(
    new Date().getMonth() === 0 ? 12 : new Date().getMonth()
  )
  const [sankeyData, setSankeyData] = createSignal<SankeyData>({
    nodes: [],
    links: [],
  })
  const [sankeyScope, setSankeyScope] = createSignal<DataScopeSummary | null>(null)
  // False when the selected month has spending but no budgets set — the diagram
  // then uses spending as the budget and we nudge the user to set real budgets.
  const [sankeyHasBudgets, setSankeyHasBudgets] = createSignal(true)
  // categoryType and stackedYear are declared above (before resources that depend on them)
  const [stackedView, setStackedView] = createSignal<'year' | 'month'>('year')
  const [stackedMonth, setStackedMonth] = createSignal(new Date().getMonth() + 1)
  const [stackedData, setStackedData] = createSignal<{
    labels: string[]
    datasets: Array<{ category: string; color: string; data: number[] }>
    numDays: number
  }>({ labels: [], datasets: [], numDays: 0 })
  const [stackedScope, setStackedScope] = createSignal<DataScopeSummary | null>(null)
  const [compareEnabled, setCompareEnabled] = createSignal(false)
  const [compareYear, setCompareYear] = createSignal(new Date().getFullYear())
  const [compareMonth, setCompareMonth] = createSignal(new Date().getMonth() + 1)
  const [compareData, setCompareData] = createSignal<{
    labels: string[]
    datasets: Array<{ category: string; color: string; data: number[] }>
  } | null>(null)
  const [weeks, setWeeks] = createSignal<Array<{ week: number; label: string }>>([])
  const [selectedWeek, setSelectedWeek] = createSignal('')
  const [heatmapModal, setHeatmapModal] = createSignal<{
    dateStr: string
    amount: number
    transactions: Transaction[]
    loading: boolean
    /** Why the day's transactions are not listed, when they could not be read. */
    note?: string
  } | null>(null)
  const [stackedChart, setStackedChart] = createSignal<ChartJS | undefined>(undefined)
  // Trends chart category focus: '' = all visible. Kept in a signal so the mobile-friendly
  // dropdown and the legend double-click solo stay one mechanism.
  const [soloCategory, setSoloCategory] = createSignal('')

  // Interactive calculation trace drawer (click, right-click, or 450ms long-press)
  const [trace, setTrace] = createSignal<CalcTrace | null>(null)
  const yearBounds = (y: number): { from: string; to: string } => ({
    from: `${y}-01-01`,
    to: `${y}-12-31`,
  })
  const monthBounds = (y: number, m: number): { from: string; to: string } => {
    const mm = String(m).padStart(2, '0')
    const lastDay = new Date(y, m, 0).getDate()
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` }
  }
  const monthRows = () => ({
    columns: ['Month', 'Income', 'Expense'],
    data: (dataOrNull()?.byMonth ?? []).map((m) => [
      m.month,
      formatAmount(m.income),
      formatAmount(m.expense),
    ]),
  })
  const categoryBreakdown = (): TraceBreakdownItem[] => {
    const rows = dataOrNull()?.byCategory ?? []
    const total = rows.reduce((s, r) => s + r.amount, 0)
    const bounds = yearBounds(stackedYear())
    const txType = categoryType()
    return rows.slice(0, 8).map((item) => ({
      label: item.category_name,
      value: formatAmount(item.amount),
      share: total > 0 ? `${((item.amount / total) * 100).toFixed(1)}%` : undefined,
      dotColor: item.category_color || undefined,
      filter: { ...bounds, type: txType, category: item.category_name },
    }))
  }
  const traceCardProps = (build: () => CalcTrace) =>
    useTraceTrigger({
      onTrace: () => {
        setTrace(build())
      },
      title: 'Click, right-click, or press and hold to trace this calculation',
    })

  const openCategoryOrbitTrace = (cat: CategoryOrbitSelection) => {
    const bounds = yearBounds(stackedYear())
    const txType = categoryType()
    const filter: TransactionFilterParams = cat.isOther
      ? { ...bounds, type: txType }
      : { ...bounds, type: txType, category: cat.name }
    setTrace({
      title: cat.name,
      subtitle: `${txType === 'income' ? 'Income' : 'Expenses'} in ${stackedYear()}`,
      formula: `Sum of ${cat.name} ${txType} transactions in ${stackedYear()}\n= ${formatAmount(cat.amount)} (${(cat.share * 100).toFixed(1)}%)`,
      scope: [`Year: ${stackedYear()}`, `Type: ${txType}`, `Category: ${cat.name}`],
      inputs: [
        { label: 'Category', value: cat.name },
        { label: 'Amount', value: formatAmount(cat.amount) },
        { label: 'Share', value: `${(cat.share * 100).toFixed(1)}%` },
      ],
      filter,
    })
  }

  const openStackedHitTrace = (hit: ChartElementHit) => {
    const primaryCount = stackedData().datasets.length
    const isCompare = hit.datasetIndex >= primaryCount
    const txType = categoryType()
    const categoryName = hit.datasetLabel.replace(/ \(\w+ ?\d{4}\)$| \(\d{4}\)$/, '')
    let bounds: { from: string; to: string }
    let windowLabel: string
    const weekNum = selectedWeek() ? parseInt(selectedWeek(), 10) : NaN
    if (!Number.isNaN(weekNum) && weekNum >= 1) {
      const targetYear = isCompare && stackedView() === 'year' ? compareYear() : stackedYear()
      const list =
        stackedView() === 'year'
          ? weeksOfYear(targetYear)
          : weeksOfMonth(targetYear, isCompare ? compareMonth() : stackedMonth())
      const wk = list.find((w) => w.week === weekNum)
      const day = wk ? daysOfWeek(wk)[hit.index] : undefined
      if (day) {
        bounds = { from: day, to: day }
        windowLabel = formatDate(day)
      } else if (wk) {
        bounds = { from: wk.start, to: wk.end }
        windowLabel = `${formatDate(wk.start)} – ${formatDate(wk.end)}`
      } else {
        bounds = yearBounds(targetYear)
        windowLabel = String(targetYear)
      }
    } else if (stackedView() === 'year') {
      const targetYear = isCompare ? compareYear() : stackedYear()
      const m = Math.max(1, Math.min(12, hit.index + 1))
      bounds = monthBounds(targetYear, m)
      windowLabel = formatDate(new Date(targetYear, m - 1, 1), 'monthLong')
    } else {
      const targetMonth = isCompare ? compareMonth() : stackedMonth()
      const targetYear = stackedYear()
      const dayNum = parseInt(hit.label.replace(/\D+/g, ''), 10)
      if (!isNaN(dayNum) && dayNum >= 1 && dayNum <= 31) {
        const d = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
        bounds = { from: d, to: d }
        windowLabel = formatDate(d)
      } else {
        bounds = monthBounds(targetYear, targetMonth)
        windowLabel = formatDate(new Date(targetYear, targetMonth - 1, 1), 'monthLong')
      }
    }
    setTrace({
      title: `${categoryName} · ${windowLabel}`,
      subtitle: 'Category Trends',
      formula: `Sum of ${categoryName} ${txType} transactions in ${windowLabel}\n= ${formatAmount(hit.value)}`,
      scope: [`Period: ${windowLabel}`, `Type: ${txType}`, `Category: ${categoryName}`],
      inputs: [
        { label: 'Category', value: categoryName },
        { label: 'Period', value: windowLabel },
        { label: 'Total', value: formatAmount(hit.value) },
      ],
      filter: { ...bounds, type: txType, category: categoryName },
    })
  }

  const openMonthlyChartHitTrace = (hit: ChartElementHit) => {
    const row = dataOrNull()?.byMonth?.[hit.index]
    if (!row) return
    const [yStr, mStr] = row.month.split('-')
    const bounds = monthBounds(Number(yStr), Number(mStr))
    const txType = hit.datasetIndex === 0 ? 'income' : 'expense'
    const label = formatDate(row.month, 'monthLong')
    setTrace({
      title: `${txType === 'income' ? 'Income' : 'Expense'} · ${label}`,
      subtitle: 'Monthly Income vs Expense',
      formula: `Sum of ${txType} transactions in ${label}\n= ${formatAmount(hit.value)}`,
      scope: [`Month: ${label}`, `Type: ${txType}`],
      inputs: [
        { label: 'Month', value: label },
        { label: 'Income', value: formatAmount(row.income) },
        { label: 'Expense', value: formatAmount(row.expense) },
      ],
      filter: { ...bounds, type: txType },
    })
  }

  const openHeatmapDayTrace = (dateStr: string, amount: number) => {
    const txType = heatmapType()
    const dayLabel = formatDate(dateStr, 'dayLong')
    setTrace({
      title: `${txType === 'income' ? 'Income' : 'Spending'} · ${dayLabel}`,
      subtitle: 'Spending Heatmap',
      formula: `Sum of ${txType} transactions on ${dayLabel}\n= ${formatAmount(amount)}`,
      scope: [`Date: ${dayLabel}`, `Type: ${txType}`],
      inputs: [
        { label: 'Date', value: dayLabel },
        { label: 'Total', value: formatAmount(amount) },
      ],
      filter: { from: dateStr, to: dateStr, type: txType },
    })
  }

  const openSankeyNodeTrace = (node: SankeyNodeHit) => {
    const bounds = monthBounds(sankeyYear(), sankeyMonth())
    const label = sankeyMonthLabel()
    const isCategoryNode = node.category === 'category'
    setTrace({
      title: node.name,
      subtitle: `Budget Flow · ${label}`,
      formula: `Flow through "${node.name}" in ${label}\n= ${formatAmount(node.value)}`,
      scope: [
        `Month: ${label}`,
        'Type: expense',
        ...(isCategoryNode ? [`Category: ${node.name}`] : []),
      ],
      inputs: [
        { label: 'Node', value: node.name },
        { label: 'Amount', value: formatAmount(node.value) },
      ],
      filter: isCategoryNode
        ? { ...bounds, type: 'expense', category: node.name }
        : { ...bounds, type: 'expense' },
    })
  }

  const activeTrace = createMemo<CalcTrace | null>(() => {
    const raw = trace()
    if (!raw) return null
    const tag = activeTag()
    const ds = dataOrNull()?.dataScope ?? stackedScope() ?? heatmapScope() ?? sankeyScope()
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
        ...(tag && f.tag === undefined ? { tag: tag.id } : {}),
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

  // Show only the datasets belonging to one category (matches the compare-mode
  // "Category (2026)" labels too); '' restores all.
  const applySoloCategory = (category: string) => {
    setSoloCategory(category)
    const chart = stackedChart()
    if (!chart) return
    chart.data.datasets.forEach((ds, i) => {
      const label = ds.label ?? ''
      const matches = !category || label === category || label.startsWith(`${category} (`)
      chart.setDatasetVisibility(i, matches)
    })
    chart.update()
  }

  // Legend click: single toggles a category, double-click within 350ms solos it
  // (or restores everything if it is already solo).
  let lastLegendClick = { index: -1, time: 0 }
  const handleLegendClick = (datasetIndex: number) => {
    const chart = stackedChart()
    if (!chart) return
    const now = Date.now()
    const isDouble = lastLegendClick.index === datasetIndex && now - lastLegendClick.time < 350
    lastLegendClick = { index: datasetIndex, time: now }
    if (isDouble) {
      const alreadySolo = chart.data.datasets.every(
        (_, i) => chart.isDatasetVisible(i) === (i === datasetIndex)
      )
      const label = chart.data.datasets[datasetIndex]?.label ?? ''
      // Strip the compare-mode " (2026)" suffix so solo keeps both series of the category
      const category = label.replace(/ \(\w+ ?\d{4}\)$| \(\d{4}\)$/, '')
      applySoloCategory(alreadySolo ? '' : category)
    } else {
      chart.setDatasetVisibility(datasetIndex, !chart.isDatasetVisible(datasetIndex))
      setSoloCategory('')
      chart.update()
    }
  }
  const [monthlyChart, setMonthlyChart] = createSignal<ChartJS | undefined>(undefined)
  const [sankeyContainer, setSankeyContainer] = createSignal<HTMLDivElement | undefined>(undefined)
  const [heatmapContainer, setHeatmapContainer] = createSignal<HTMLDivElement | undefined>(
    undefined
  )
  const [availableYears, setAvailableYears] = createSignal<number[]>([new Date().getFullYear()])
  const [monthlyMonth, setMonthlyMonth] = createSignal(new Date().getMonth() + 1)

  // Monthly stats resource — auto-fetches when year/month change, on a profile switch, and
  // on any write that moves spending
  const [monthlyStatsResource, { refetch: refetchMonthlyStats }] = createResource(
    gatedSource('analytics', () => ({
      year: stackedYear(),
      month: monthlyMonth(),
      inc: includeExcluded(),
      tagId: selectedTagId(),
      pv: state.profileVersion,
      v: entityVersion('analytics'),
    })),
    async ({ year, month, inc, tagId }) => {
      const mKey = `${year}-${String(month).padStart(2, '0')}`
      const now = new Date()
      const monthsNeeded = (now.getFullYear() - year) * 12 + now.getMonth() + 1
      const excl = inc ? '&include_excluded=1' : ''
      const tagQ = tagId ? `&tagId=${tagId}` : ''
      const [monthlyRes, summaryRes] = await Promise.all([
        withinTime(
          apiHouseholdGet<MonthlyStatsRow[]>(
            `/api/stats/monthly?months=${Math.max(24, monthsNeeded)}${excl}${tagQ}`
          )
        ),
        withinTime(
          apiHouseholdGet<{ dataScope?: DataScopeSummary }>(
            `/api/dashboard/summary?year=${year}&month=${month}${excl}${tagQ}`
          )
        ).catch(() => ({ dataScope: undefined })),
      ])
      const months = Array.isArray(monthlyRes) ? monthlyRes : []
      const found = months.find((m) => m.month === mKey)
      if (found) {
        const income = found.income || 0
        const expense = found.expense || 0
        return {
          income,
          expense,
          savingsRate: income > 0 ? ((income - expense) / income) * 100 : 0,
          dataScope: summaryRes?.dataScope ?? null,
        }
      }
      return { income: 0, expense: 0, savingsRate: 0, dataScope: summaryRes?.dataScope ?? null }
    }
  )
  const monthlyStats = () => monthlyStatsResource.latest ?? null

  // Available years resource — auto-fetches on profile change, and on a write that could add a
  // year (an import of old statements, a back-dated transaction)
  const [yearsResource] = createResource(
    gatedSource('analytics', () =>
      [state.profileVersion, entityVersion('analytics'), selectedTagId() ?? ''].join('|')
    ),
    async () => {
      // A failed read leaves the year pickers on this year. It is read in an effect outside every
      // section, so a throw here would take the whole page instead of one box.
      const { years } = await api
        .getTransactionYears(selectedTagId())
        .catch(() => ({ years: [] as number[] }))
      if (years.length > 0) return [...years].sort((a, b) => b - a)
      return [new Date().getFullYear()]
    }
  )
  // Propagate years to signal and validate selections
  createEffect(() => {
    const sorted = yearsResource.latest
    if (sorted && sorted.length > 0) {
      setAvailableYears(sorted)
      if (!sorted.includes(stackedYear())) setStackedYear(sorted[0])
      if (!sorted.includes(heatmapYear())) setHeatmapYear(sorted[0])
      if (!sorted.includes(sankeyYear())) setSankeyYear(sorted[0])
    }
  })

  // Load weeks for month drill-down
  const loadWeeks = async () => {
    const year = stackedYear()
    const month = stackedMonth()
    if (!month) {
      setWeeks([])
      return
    }
    try {
      const res = await apiHouseholdGet<{ weeks: WeekData[] }>(
        `/api/analytics/weeks?year=${year}&month=${month}`
      )
      setWeeks(res.weeks || [])
    } catch (_e) {
      console.error('Failed to load weeks')
      setWeeks([])
    }
  }

  // Handle heatmap day click drill-down
  const handleHeatmapDayClick = async (dateStr: string, amount: number) => {
    setHeatmapModal({ dateStr, amount, transactions: [], loading: true })
    try {
      const type = heatmapType()
      const tagQ = selectedTagId() ? `&tag=${selectedTagId()}` : ''
      // The Worker answers { rows, total, ... } and local-first a bare array.
      const res = await apiHouseholdGet(
        `/api/transactions?startDate=${dateStr}&endDate=${dateStr}&type=${type}${tagQ}&limit=20`
      )
      setHeatmapModal({ dateStr, amount, transactions: listRows<Transaction>(res), loading: false })
    } catch (e) {
      console.error('Failed to load day transactions', e)
      // On a profile shared as totals only this says why, instead of claiming an empty day.
      const note = describeFailure(e).message
      setHeatmapModal({ dateStr, amount, transactions: [], loading: false, note })
    }
  }

  const closeHeatmapModal = () => setHeatmapModal(null)

  // What each chart's own load failed with, shown in that chart's place (WidgetBoundary). Null
  // while it holds.
  const [heatmapError, setHeatmapError] = createSignal<unknown>(null)
  const [sankeyError, setSankeyError] = createSignal<unknown>(null)
  const [stackedError, setStackedError] = createSignal<unknown>(null)

  // Load heatmap data
  const loadHeatmapData = async () => {
    try {
      const excl = includeExcluded() ? '&include_excluded=1' : ''
      const tagQ = selectedTagId() ? `&tagId=${selectedTagId()}` : ''
      const res = await withinTime(
        apiHouseholdGet<HeatmapResponse>(
          `/api/analytics/daily-heatmap?year=${heatmapYear()}&type=${heatmapType()}${excl}${tagQ}`
        )
      )
      const dataMap = new Map<string, number>()
      if (res.dates) {
        Object.entries(res.dates).forEach(([date, amount]) => {
          const numAmount = typeof amount === 'number' && !isNaN(amount) ? amount : 0
          if (numAmount > 0) {
            dataMap.set(date, numAmount)
          }
        })
      }
      setHeatmapData(dataMap)
      setHeatmapScope(res.dataScope ?? null)
      setHeatmapError(null)
    } catch (err) {
      console.error('Failed to load heatmap', err)
      setHeatmapError(err)
    }
  }

  // Month/year the Sankey is showing, e.g. "April 2026".
  const sankeyMonthLabel = () =>
    formatDate(new Date(sankeyYear(), sankeyMonth() - 1, 1), 'monthLong')

  // Send the user to the Budgets page to set budgets for the flow diagram.
  const goToBudgets = () => {
    window.location.hash = '#budgets'
  }

  // Load sankey data
  const loadSankeyData = async () => {
    try {
      const excl = includeExcluded() ? '&include_excluded=1' : ''
      const tagQ = selectedTagId() ? `&tagId=${selectedTagId()}` : ''
      const res = await withinTime(
        apiHouseholdGet<SankeyResponse>(
          `/api/analytics/sankey?year=${sankeyYear()}&month=${sankeyMonth()}${excl}${tagQ}`
        )
      )
      setSankeyData({ nodes: res.nodes || [], links: res.links || [] })
      setSankeyScope(res.dataScope ?? null)
      // Older responses omit the flag; assume budgeted so we don't nag wrongly.
      setSankeyHasBudgets(res.hasBudgets !== false)
      setSankeyError(null)
    } catch (err) {
      console.error('Failed to load sankey data', err)
      setSankeyError(err)
      setSankeyData({ nodes: [], links: [] })
      setSankeyScope(null)
      setSankeyHasBudgets(true)
    }
  }

  // Load stacked trend data
  const loadStackedData = async () => {
    try {
      // New data arrives with every dataset visible again — reflect that in the dropdown
      setSoloCategory('')
      const isYearView = stackedView() === 'year'
      const params = new URLSearchParams({
        year: String(stackedYear()),
        type: categoryType(),
      })
      if (!isYearView) {
        params.set('month', String(stackedMonth()))
      }
      const week = selectedWeek()
      if (week) params.set('week', week)
      if (includeExcluded()) params.set('include_excluded', '1')
      if (selectedTagId() !== null) params.set('tagId', String(selectedTagId()))
      const res = await withinTime(
        apiHouseholdGet<CategoryTrendsResponse>(
          `/api/analytics/category-trends?${params.toString()}`
        )
      )
      setStackedData({
        labels: res.labels || [],
        datasets: (res.datasets || []).map((d) => ({ ...d, color: d.color || '#6366f1' })),
        numDays: res.numDays || 0,
      })
      setStackedScope(res.dataScope ?? null)
      setStackedError(null)

      if (compareEnabled()) {
        const cmpParams = new URLSearchParams({
          year: isYearView ? String(compareYear()) : String(stackedYear()),
          type: categoryType(),
        })
        if (!isYearView) {
          cmpParams.set('month', String(compareMonth()))
        }
        const cmpWeek = selectedWeek()
        if (cmpWeek) cmpParams.set('week', cmpWeek)
        if (includeExcluded()) cmpParams.set('include_excluded', '1')
        if (selectedTagId() !== null) cmpParams.set('tagId', String(selectedTagId()))
        try {
          const cmpRes = await apiHouseholdGet<CategoryTrendsResponse>(
            `/api/analytics/category-trends?${cmpParams.toString()}`
          )
          setCompareData({
            labels: cmpRes.labels || [],
            datasets: (cmpRes.datasets || []).map((d) => ({ ...d, color: d.color || '#6366f1' })),
          })
        } catch (_e) {
          console.error('Failed to load comparison data')
          setCompareData(null)
        }
      } else {
        setCompareData(null)
      }
    } catch (err) {
      console.error('Failed to load stacked data', err)
      setStackedError(err)
      setStackedData({ labels: [], datasets: [], numDays: 0 })
      setCompareData(null)
    }
  }

  // Get total income
  const totalIncome = createMemo(() => {
    return dataOrNull()?.byMonth.reduce((sum, m) => sum + m.income, 0) || 0
  })

  // Get total expense
  const totalExpense = createMemo(() => {
    return dataOrNull()?.byMonth.reduce((sum, m) => sum + m.expense, 0) || 0
  })

  // Format currency
  const formatAmount = (amount: number): string => {
    return formatCurrency(amount)
  }

  // Format percent
  const formatPercent = (value: number): string => {
    return `${value.toFixed(1)}%`
  }

  // Export SVG (D3 charts) as PNG
  const exportSvgAsPng = (container: HTMLDivElement | undefined, filename: string) => {
    const svg = container?.querySelector('svg')
    if (!svg) return
    const svgData = new XMLSerializer().serializeToString(svg)
    const canvas = document.createElement('canvas')
    const rect = svg.getBoundingClientRect()
    canvas.width = rect.width || 800
    canvas.height = rect.height || 400
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const img = new Image()
    img.onload = () => {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${filename}.png`)
      })
    }
    const bytes = new TextEncoder().encode(svgData)
    const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
    img.src = `data:image/svg+xml;base64,${btoa(binary)}`
  }

  // The imperative charts load on mount and again, while Analytics is visible, on a profile
  // switch or any write that moves them — spending reaches all of them through the `analytics`
  // fan-out, and the budget flow also splits it against budgets. Hidden, they are marked stale
  // and load once on the next show. They used to load once in onMount and afterwards only when
  // their own controls were touched; the budget flow did not load at all until then.
  refetchOnActive(
    'analytics',
    () => [state.profileVersion, entityVersion('analytics'), includeExcluded(), selectedTagId()],
    () => {
      void loadStackedData()
      if (stackedView() === 'month') void loadWeeks()
      void loadHeatmapData()
    }
  )
  refetchOnActive(
    'analytics',
    () => [
      state.profileVersion,
      entityVersion('analytics'),
      entityVersion('budgets'),
      includeExcluded(),
      selectedTagId(),
    ],
    () => {
      void loadSankeyData()
    }
  )

  return (
    <div class={`page page-analytics page-enter instrument-deck ${styles.analyticsPage}`}>
      <div class={styles.pageHeader}>
        <h1 data-test-id="analytics-header" data-tour="analytics-header">
          Analytics
          {/* Subtitle copy lives in a tooltip (a text line wraps badly on phones). */}
          <InfoTip text="Visualize your financial data and track trends" />
        </h1>
        <Show when={tags().length > 0}>
          <div class={styles.tagFilterBar}>
            <select
              class={styles.heatmapTypeSelect}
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
              <For each={tags()}>
                {(tag) => (
                  <option value={String(tag.id)} selected={selectedTagId() === tag.id}>
                    #{tag.name}
                  </option>
                )}
              </For>
            </select>
            <Show when={activeTag()}>
              {(tag) => (
                <button
                  type="button"
                  class={styles.tagClearBtn}
                  data-test-id="analytics-tag-clear"
                  onClick={() => setSelectedTagId(null)}
                >
                  Clear #{tag().name}
                </button>
              )}
            </Show>
          </div>
        </Show>
      </div>
      <Show when={activeTag()}>
        {(tag) => (
          <div class={styles.tagScopeBanner} data-test-id="analytics-tag-banner" role="status">
            <span>
              Showing P&amp;L and charts for tag <strong>#{tag().name}</strong>.
            </span>
            <a
              href={`#transactions?tag=${tag().id}`}
              class={styles.tagScopeLink}
              data-test-id="analytics-tag-transactions-link"
            >
              View tagged transactions
            </a>
          </div>
        )}
      </Show>

      {/* Jump-to-section orbit rail (desktop) — anchors are the OrbitalDividers below. */}
      <SectionRail
        sections={[
          { id: 'analytics-sec-overview', label: 'Overview' },
          { id: 'analytics-sec-trends', label: 'Category Trends' },
          { id: 'analytics-sec-by-category', label: 'By Category' },
          { id: 'analytics-sec-monthly', label: 'Monthly Income vs Expense' },
          { id: 'analytics-sec-heatmap', label: 'Spending Heatmap' },
          { id: 'analytics-sec-flow', label: 'Budget Flow' },
          { id: 'analytics-sec-savings', label: 'Savings Rate' },
          { id: 'analytics-sec-top-categories', label: 'Top Categories' },
          { id: 'analytics-sec-recent', label: 'Recent Transactions' },
        ]}
      />

      {loading() ? (
        <div class={styles.emptyState}>Loading analytics...</div>
      ) : (
        <>
          {/* Summary Stats */}
          <WidgetBoundary
            id="analytics-overview"
            title="Overview"
            onRetry={() => void refetchAnalytics()}
          >
            <div
              id="analytics-sec-overview"
              class={styles.analyticsStats}
              style={{ 'scroll-margin-top': '18px' }}
            >
              <div
                class={styles.statCard}
                {...traceCardProps(() => ({
                  title: 'Savings Rate',
                  subtitle: String(stackedYear()),
                  formula: `(Total income − Total expenses) ÷ Total income × 100\n= (${formatAmount(totalIncome())} − ${formatAmount(totalExpense())}) ÷ ${formatAmount(totalIncome())} × 100\n= ${formatPercent(data()!.savingsRate)}`,
                  scope: [`Year: ${stackedYear()}`, 'Includes income and expenses'],
                  inputs: [
                    { label: 'Year', value: stackedYear() },
                    { label: 'Total income', value: formatAmount(totalIncome()) },
                    { label: 'Total expenses', value: formatAmount(totalExpense()) },
                  ],
                  breakdown: [
                    {
                      label: 'Total income',
                      value: formatAmount(totalIncome()),
                      dotColor: 'var(--income)',
                      filter: { ...yearBounds(stackedYear()), type: 'income' },
                    },
                    {
                      label: 'Total expenses',
                      value: formatAmount(totalExpense()),
                      dotColor: 'var(--expense)',
                      filter: { ...yearBounds(stackedYear()), type: 'expense' },
                    },
                  ],
                  rows: monthRows(),
                  filter: yearBounds(stackedYear()),
                  note: 'Summed across all months with activity in the selected year.',
                }))}
              >
                <div class={styles.statLabel}>
                  Savings Rate
                  <DataScopeInfo
                    text={`(Income − Expenses) ÷ Income × 100, across ${stackedYear()}`}
                    metricKind="net"
                    scope={data()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="analytics-scope-savings-rate"
                  />
                </div>
                <div
                  class={`${styles.statValue} ${data()!.savingsRate >= 20 ? styles.positive : data()!.savingsRate >= 10 ? styles.warning : styles.negative}`}
                >
                  {formatPercent(data()!.savingsRate)}
                </div>
                <div class={styles.statDesc}>{stackedYear()}</div>
              </div>
              <div
                class={styles.statCard}
                {...traceCardProps(() => ({
                  title: 'Total Income',
                  subtitle: String(stackedYear()),
                  formula: `Sum of monthly income totals in ${stackedYear()}\n= ${formatAmount(totalIncome())}`,
                  scope: [`Year: ${stackedYear()}`, 'Type: income'],
                  inputs: [
                    { label: 'Year', value: stackedYear() },
                    { label: 'Months with data', value: data()!.byMonth.length },
                  ],
                  rows: monthRows(),
                  filter: { ...yearBounds(stackedYear()), type: 'income' },
                  note: 'Summed across all months with activity in the selected year.',
                }))}
              >
                <div class={styles.statLabel}>
                  Total Income
                  <DataScopeInfo
                    text={`Sum of all income transactions in ${stackedYear()}`}
                    metricKind="income"
                    scope={data()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="analytics-scope-income"
                  />
                </div>
                <div class={`${styles.statValue} ${styles.positive}`}>
                  {formatAmount(totalIncome())}
                </div>
                <div class={styles.statDesc}>{stackedYear()}</div>
              </div>
              <div
                class={styles.statCard}
                {...traceCardProps(() => ({
                  title: 'Total Expense',
                  subtitle: String(stackedYear()),
                  formula: `Sum of monthly expense totals in ${stackedYear()}\n= ${formatAmount(totalExpense())}`,
                  scope: [`Year: ${stackedYear()}`, 'Type: expense'],
                  inputs: [
                    { label: 'Year', value: stackedYear() },
                    { label: 'Months with data', value: data()!.byMonth.length },
                  ],
                  breakdown: categoryType() === 'expense' ? categoryBreakdown() : undefined,
                  rows: monthRows(),
                  filter: { ...yearBounds(stackedYear()), type: 'expense' },
                  note: 'Summed across all months with activity in the selected year.',
                }))}
              >
                <div class={styles.statLabel}>
                  Total Expense
                  <DataScopeInfo
                    text={`Sum of all expense transactions in ${stackedYear()}`}
                    metricKind="expense"
                    scope={data()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="analytics-scope-expense"
                  />
                </div>
                <div class={`${styles.statValue} ${styles.negative}`}>
                  {formatAmount(totalExpense())}
                </div>
                <div class={styles.statDesc}>{stackedYear()}</div>
              </div>
              <div
                class={styles.statCard}
                {...traceCardProps(() => ({
                  title: 'Net Savings',
                  subtitle: String(stackedYear()),
                  formula: `Total income − Total expenses\n= ${formatAmount(totalIncome())} − ${formatAmount(totalExpense())}\n= ${formatAmount(totalIncome() - totalExpense())}`,
                  scope: [`Year: ${stackedYear()}`, 'Includes income and expenses'],
                  inputs: [
                    { label: 'Year', value: stackedYear() },
                    { label: 'Total income', value: formatAmount(totalIncome()) },
                    { label: 'Total expenses', value: formatAmount(totalExpense()) },
                  ],
                  breakdown: [
                    {
                      label: 'Total income',
                      value: formatAmount(totalIncome()),
                      dotColor: 'var(--income)',
                      filter: { ...yearBounds(stackedYear()), type: 'income' },
                    },
                    {
                      label: 'Total expenses',
                      value: formatAmount(totalExpense()),
                      dotColor: 'var(--expense)',
                      filter: { ...yearBounds(stackedYear()), type: 'expense' },
                    },
                  ],
                  rows: monthRows(),
                  filter: yearBounds(stackedYear()),
                }))}
              >
                <div class={styles.statLabel}>
                  Net Savings
                  <DataScopeInfo
                    text={`Total income − total expenses in ${stackedYear()}`}
                    metricKind="net"
                    scope={data()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="analytics-scope-net"
                  />
                </div>
                <div class={`${styles.statValue} ${styles.positive}`}>
                  {formatAmount(totalIncome() - totalExpense())}
                </div>
                <div class={styles.statDesc}>Income - Expenses</div>
              </div>
            </div>
          </WidgetBoundary>

          {/* Monthly Savings Card */}
          <div class={styles.analyticsStats} style="margin-bottom:24px">
            <div
              class={styles.statCard}
              style="border-left:3px solid var(--primary)"
              data-test-id="analytics-monthly-savings"
            >
              <div class={styles.statLabel}>
                Monthly Savings (
                {formatDate(new Date(stackedYear(), monthlyMonth() - 1), 'monthLong')})
              </div>
              <div class={styles.heatmapControls} style="justify-content:flex-start;margin-top:8px">
                <select
                  class={styles.heatmapTypeSelect}
                  value={monthlyMonth()}
                  onchange={(e) => setMonthlyMonth(Number(e.currentTarget.value))}
                  data-test-id="analytics-monthly-month"
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option value={i + 1}>{MONTHS_LONG[i]}</option>
                  ))}
                </select>
              </div>
            </div>
            <WidgetBoundary
              id="analytics-month"
              title="Monthly savings"
              class={styles.statCard}
              onRetry={() => void refetchMonthlyStats()}
            >
              {monthlyStats() && (
                <>
                  {(() => {
                    const monthLabel = () =>
                      formatDate(new Date(stackedYear(), monthlyMonth() - 1), 'monthLong')
                    const monthTrace = (
                      title: string,
                      formulaLine: string,
                      txType?: 'income' | 'expense'
                    ): CalcTrace => ({
                      title,
                      subtitle: monthLabel(),
                      formula: formulaLine,
                      scope: [`Month: ${monthLabel()}`, ...(txType ? [`Type: ${txType}`] : [])],
                      inputs: [
                        { label: 'Month', value: monthLabel() },
                        { label: 'Income', value: formatAmount(monthlyStats()!.income) },
                        { label: 'Expenses', value: formatAmount(monthlyStats()!.expense) },
                      ],
                      filter: {
                        ...monthBounds(stackedYear(), monthlyMonth()),
                        ...(txType ? { type: txType } : {}),
                      },
                      note: 'Summed across all matching transactions in the selected month.',
                    })
                    return (
                      <>
                        <div
                          class={styles.statCard}
                          data-test-id="analytics-monthly-income"
                          {...traceCardProps(() =>
                            monthTrace(
                              'Monthly Income',
                              `Sum of income transactions in ${monthLabel()}\n= ${formatAmount(monthlyStats()!.income)}`,
                              'income'
                            )
                          )}
                        >
                          <div class={styles.statLabel}>
                            Monthly Income
                            <DataScopeInfo
                              text={`Sum of income transactions in ${monthLabel()}`}
                              metricKind="income"
                              scope={monthlyStats()?.dataScope}
                              profiles={selectedProfileNames()}
                              tagName={activeTag()?.name ?? null}
                              onToggleIncludeExcluded={toggleIncludeExcluded}
                              testId="analytics-scope-monthly-income"
                            />
                          </div>
                          <div class={`${styles.statValue} ${styles.positive}`}>
                            {formatAmount(monthlyStats()!.income)}
                          </div>
                        </div>
                        <div
                          class={styles.statCard}
                          data-test-id="analytics-monthly-expense"
                          {...traceCardProps(() =>
                            monthTrace(
                              'Monthly Expense',
                              `Sum of expense transactions in ${monthLabel()}\n= ${formatAmount(monthlyStats()!.expense)}`,
                              'expense'
                            )
                          )}
                        >
                          <div class={styles.statLabel}>
                            Monthly Expense
                            <DataScopeInfo
                              text={`Sum of expense transactions in ${monthLabel()}`}
                              metricKind="expense"
                              scope={monthlyStats()?.dataScope}
                              profiles={selectedProfileNames()}
                              tagName={activeTag()?.name ?? null}
                              onToggleIncludeExcluded={toggleIncludeExcluded}
                              testId="analytics-scope-monthly-expense"
                            />
                          </div>
                          <div class={`${styles.statValue} ${styles.negative}`}>
                            {formatAmount(monthlyStats()!.expense)}
                          </div>
                        </div>
                        <div
                          class={styles.statCard}
                          {...traceCardProps(() =>
                            monthTrace(
                              'Monthly Net',
                              `Income − Expenses\n= ${formatAmount(monthlyStats()!.income)} − ${formatAmount(monthlyStats()!.expense)}\n= ${formatAmount(monthlyStats()!.income - monthlyStats()!.expense)}`
                            )
                          )}
                        >
                          <div class={styles.statLabel}>
                            Monthly Net
                            <DataScopeInfo
                              text={`Income − expenses in ${monthLabel()}`}
                              metricKind="net"
                              scope={monthlyStats()?.dataScope}
                              profiles={selectedProfileNames()}
                              tagName={activeTag()?.name ?? null}
                              onToggleIncludeExcluded={toggleIncludeExcluded}
                              testId="analytics-scope-monthly-net"
                            />
                          </div>
                          <div
                            class={`${styles.statValue} ${monthlyStats()!.income - monthlyStats()!.expense >= 0 ? styles.positive : styles.negative}`}
                          >
                            {formatAmount(monthlyStats()!.income - monthlyStats()!.expense)}
                          </div>
                        </div>
                        <div
                          class={styles.statCard}
                          {...traceCardProps(() =>
                            monthTrace(
                              'Monthly Savings Rate',
                              `(Income − Expenses) ÷ Income × 100\n= (${formatAmount(monthlyStats()!.income)} − ${formatAmount(monthlyStats()!.expense)}) ÷ ${formatAmount(monthlyStats()!.income)} × 100\n= ${formatPercent(monthlyStats()!.savingsRate)}`
                            )
                          )}
                        >
                          <div class={styles.statLabel}>
                            Monthly Savings Rate
                            <DataScopeInfo
                              text={`(Income − Expenses) ÷ Income × 100, for ${monthLabel()}`}
                              metricKind="net"
                              scope={monthlyStats()?.dataScope}
                              profiles={selectedProfileNames()}
                              tagName={activeTag()?.name ?? null}
                              onToggleIncludeExcluded={toggleIncludeExcluded}
                              testId="analytics-scope-monthly-rate"
                            />
                          </div>
                          <div
                            class={`${styles.statValue} ${monthlyStats()!.savingsRate >= 20 ? styles.positive : monthlyStats()!.savingsRate >= 10 ? styles.warning : styles.negative}`}
                          >
                            {formatPercent(monthlyStats()!.savingsRate)}
                          </div>
                          <div class={styles.statDesc}>Target: 20%+</div>
                        </div>
                      </>
                    )
                  })()}
                </>
              )}
            </WidgetBoundary>
          </div>

          {/* Stacked Trends - Full Width */}
          <WidgetBoundary
            id="analytics-trends"
            title="Category trends"
            error={stackedError()}
            onRetry={() => void loadStackedData()}
          >
            <div class={styles.chartsFullWidth}>
              <OrbitalDivider
                id="analytics-sec-trends"
                label="Category Trends"
                meta={`${
                  stackedView() === 'year'
                    ? stackedYear()
                    : formatDate(new Date(stackedYear(), stackedMonth() - 1), 'monthLong')
                }${
                  compareEnabled()
                    ? stackedView() === 'year'
                      ? ` vs ${compareYear()}`
                      : ` vs ${formatDate(new Date(stackedYear(), compareMonth() - 1), 'monthLong')}`
                    : ''
                }`}
              />
              <div class={styles.analyticsChart}>
                <div class={`${styles.heatmapHeader} ${styles.heatmapHeaderEnd}`}>
                  <div class={styles.heatmapControls}>
                    <DataScopeInfo
                      text={`Category trends for ${stackedYear()}`}
                      metricKind={categoryType()}
                      scope={stackedScope()}
                      profiles={selectedProfileNames()}
                      tagName={activeTag()?.name ?? null}
                      onToggleIncludeExcluded={toggleIncludeExcluded}
                      alwaysShow={false}
                      testId="analytics-scope-trends"
                    />
                    <ExportChartButton
                      chart={stackedChart()}
                      filename="category-trends"
                      variant="inline"
                    />
                    {stackedData().datasets.length > 0 && (
                      <select
                        class={styles.heatmapTypeSelect}
                        value={soloCategory()}
                        onchange={(e) => {
                          applySoloCategory(e.currentTarget.value)
                        }}
                        title="Focus the chart on a single category"
                      >
                        <option value="">All categories</option>
                        <For each={stackedData().datasets}>
                          {(d) => (
                            <option value={d.category} selected={d.category === soloCategory()}>
                              {d.category}
                            </option>
                          )}
                        </For>
                      </select>
                    )}
                    <select
                      class={styles.heatmapTypeSelect}
                      value={categoryType()}
                      onchange={(e) => {
                        setCategoryType(e.currentTarget.value as 'expense' | 'income')
                        loadStackedData()
                      }}
                    >
                      <option value="expense">Expenses</option>
                      <option value="income">Income</option>
                    </select>
                    <select
                      class={styles.heatmapTypeSelect}
                      value={stackedView()}
                      onchange={(e) => {
                        setStackedView(e.currentTarget.value as 'year' | 'month')
                        loadStackedData()
                      }}
                    >
                      <option value="year">Year View</option>
                      <option value="month">Month View</option>
                    </select>
                    <select
                      class={styles.heatmapYearSelect}
                      value={stackedYear()}
                      onchange={(e) => {
                        setStackedYear(Number(e.currentTarget.value))
                        // As a new month does: the weeks are the month's of this year, and the
                        // week picked in another year may not be one of them.
                        setSelectedWeek('')
                        loadStackedData()
                        loadWeeks()
                      }}
                      data-test-id="analytics-trends-year"
                    >
                      <For each={availableYears()}>
                        {(year) => <option value={year}>{year}</option>}
                      </For>
                    </select>
                    {stackedView() === 'month' && (
                      <>
                        <select
                          class={styles.heatmapTypeSelect}
                          value={stackedMonth()}
                          onchange={(e) => {
                            setStackedMonth(Number(e.currentTarget.value))
                            setSelectedWeek('')
                            loadStackedData()
                            loadWeeks()
                          }}
                        >
                          {Array.from({ length: 12 }, (_, i) => (
                            <option value={i + 1}>{MONTHS_LONG[i]}</option>
                          ))}
                        </select>
                        {weeks().length > 0 && (
                          <select
                            class={styles.heatmapTypeSelect}
                            value={selectedWeek()}
                            onchange={(e) => {
                              setSelectedWeek(e.currentTarget.value)
                              loadStackedData()
                            }}
                          >
                            <option value="">All Weeks</option>
                            <For each={weeks()}>
                              {(w) => (
                                <option value={w.week} selected={String(w.week) === selectedWeek()}>
                                  {w.label}
                                </option>
                              )}
                            </For>
                          </select>
                        )}
                      </>
                    )}
                    <button
                      class={styles.compareBtn}
                      classList={{ [styles.compareActive!]: compareEnabled() }}
                      onclick={() => {
                        setCompareEnabled(!compareEnabled())
                        loadStackedData()
                      }}
                      title={
                        stackedView() === 'year'
                          ? 'Compare category spending with another year'
                          : 'Compare category spending with another month'
                      }
                    >
                      {compareEnabled() ? 'Hide Compare' : 'Compare'}
                    </button>
                    {compareEnabled() && stackedView() === 'year' && (
                      <select
                        class={styles.heatmapTypeSelect}
                        value={compareYear()}
                        onchange={(e) => {
                          setCompareYear(Number(e.currentTarget.value))
                          loadStackedData()
                        }}
                        title="Select year to compare against"
                      >
                        <For each={availableYears().filter((y) => y !== stackedYear())}>
                          {(year) => <option value={year}>{year}</option>}
                        </For>
                      </select>
                    )}
                    {compareEnabled() && stackedView() === 'month' && (
                      <select
                        class={styles.heatmapTypeSelect}
                        value={compareMonth()}
                        onchange={(e) => {
                          setCompareMonth(Number(e.currentTarget.value))
                          loadStackedData()
                        }}
                        title="Select month to compare against"
                      >
                        {Array.from({ length: 12 }, (_, i) => (
                          <option value={i + 1}>{MONTHS_LONG[i]}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
                {compareEnabled() && compareData() && (
                  <div style="font-size:12px;color:var(--text-secondary);margin-bottom:12px;padding:0 4px;">
                    Dashed outlines show{' '}
                    {stackedView() === 'year'
                      ? compareYear()
                      : formatDate(new Date(stackedYear(), compareMonth() - 1), 'monthLong')}{' '}
                    data for comparison
                  </div>
                )}
                <div class={styles.chartContainer} data-tour="analytics-trends">
                  {stackedData().datasets.length === 0 ? (
                    <div class={styles.emptyState}>No category trend data available</div>
                  ) : (
                    <Chart
                      type="bar"
                      onReady={setStackedChart}
                      onElementClick={openStackedHitTrace}
                      data={{
                        labels:
                          compareEnabled() && stackedView() === 'year'
                            ? stackedData().labels.map((l: string) => l.replace(/\s+\d{4}$/, ''))
                            : stackedData().labels,
                        datasets: [
                          ...stackedData().datasets.map((ds) => ({
                            label:
                              compareEnabled() && stackedView() === 'year'
                                ? `${ds.category} (${stackedYear()})`
                                : compareEnabled()
                                  ? `${ds.category} (${formatDate(new Date(stackedYear(), stackedMonth() - 1), 'month')})`
                                  : ds.category,
                            data: ds.data,
                            backgroundColor: ds.color || '#6366f1',
                            borderWidth: 0,
                          })),
                          ...(compareData()
                            ? compareData()!.datasets.map((ds) => ({
                                label:
                                  stackedView() === 'year'
                                    ? `${ds.category} (${compareYear()})`
                                    : `${ds.category} (${formatDate(new Date(stackedYear(), compareMonth() - 1), 'month')})`,
                                data: ds.data,
                                backgroundColor: ds.color ? `${ds.color}66` : '#6366f166',
                                borderColor: ds.color || '#6366f1',
                                borderWidth: 2,
                                borderDash: [4, 4],
                              }))
                            : []),
                        ],
                      }}
                      options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        scales: {
                          x: {
                            stacked: true,
                            ticks: mobileXTicks(chartColors().text),
                            grid: { color: chartColors().border },
                          },
                          y: {
                            stacked: true,
                            beginAtZero: true,
                            ticks: {
                              callback: (value: string | number) => formatCurrency(value as number),
                              color: chartColors().text,
                            },
                            grid: { color: chartColors().border },
                          },
                        },
                        plugins: {
                          legend: {
                            position: 'bottom',
                            onClick: (_e, legendItem) => {
                              if (legendItem.datasetIndex !== undefined)
                                handleLegendClick(legendItem.datasetIndex)
                            },
                            labels: compactLegendLabels(chartColors().text),
                          },
                          tooltip: {
                            callbacks: {
                              label: (ctx) =>
                                `${ctx.dataset.label}: ${formatCurrency(ctx.raw as number)}`,
                            },
                          },
                        },
                      }}
                      height={350}
                      width="100%"
                    />
                  )}
                </div>
                {stackedData().datasets.length > 0 && (
                  <div style="font-size:12px;color:var(--text-secondary);margin-top:6px;padding:0 4px;">
                    Tip: click a category in the legend to hide it, double-click to show only that
                    category. On small screens use the category dropdown above.
                  </div>
                )}
                {/* Averages below stacked chart */}
                {stackedData().numDays > 0 && (
                  <div class={styles.averages}>
                    <div class={styles.avgCard}>
                      <div class={styles.avgLabel}>
                        Daily Average
                        <InfoTip
                          text={`Chart total ÷ ${stackedData().numDays} days in the selected period`}
                        />
                      </div>
                      <div class={styles.avgValue}>
                        {formatAmount(
                          stackedData().datasets.reduce(
                            (sum, ds) => sum + ds.data.reduce((a, b) => a + b, 0),
                            0
                          ) / stackedData().numDays
                        )}
                      </div>
                    </div>
                    <div class={styles.avgCard}>
                      <div class={styles.avgLabel}>
                        Weekly Average
                        <InfoTip text="Daily average × 7" />
                      </div>
                      <div class={styles.avgValue}>
                        {formatAmount(
                          (stackedData().datasets.reduce(
                            (sum, ds) => sum + ds.data.reduce((a, b) => a + b, 0),
                            0
                          ) /
                            stackedData().numDays) *
                            7
                        )}
                      </div>
                    </div>
                    <div class={styles.avgCard}>
                      <div class={styles.avgLabel}>
                        Monthly Average
                        <InfoTip text="Daily average × 30" />
                      </div>
                      <div class={styles.avgValue}>
                        {formatAmount(
                          (stackedData().datasets.reduce(
                            (sum, ds) => sum + ds.data.reduce((a, b) => a + b, 0),
                            0
                          ) /
                            stackedData().numDays) *
                            30
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </WidgetBoundary>

          {/* Two Column: Category Doughnut + Monthly Trends */}
          <div class={styles.chartsTwoCol}>
            <WidgetBoundary
              id="analytics-by-category"
              title="By category"
              class={styles.chartCol}
              onRetry={() => void refetchAnalytics()}
            >
              <div class={styles.chartCol}>
                <OrbitalDivider
                  id="analytics-sec-by-category"
                  label={
                    categoryType() === 'expense' ? 'Spending by Category' : 'Income by Category'
                  }
                  meta={String(stackedYear())}
                />
                <div class={styles.analyticsChart}>
                  <div class={`${styles.heatmapHeader} ${styles.heatmapHeaderEnd}`}>
                    <div class={styles.heatmapControls}>
                      <select
                        class={styles.heatmapTypeSelect}
                        value={categoryType()}
                        onchange={(e) => {
                          setCategoryType(e.currentTarget.value as 'expense' | 'income')
                          loadStackedData()
                        }}
                      >
                        <option value="expense">Expenses</option>
                        <option value="income">Income</option>
                      </select>
                    </div>
                  </div>
                  <div class={styles.chartContainer}>
                    {data()!.byCategory.length === 0 ? (
                      <div class={styles.emptyState}>No {categoryType()} data</div>
                    ) : (
                      <CategoryOrbits
                        categories={data()!.byCategory}
                        periodText={String(stackedYear())}
                        label={categoryType() === 'income' ? 'earned' : 'spent'}
                        maxRings={7}
                        onSelectCategory={openCategoryOrbitTrace}
                      />
                    )}
                  </div>
                </div>
              </div>
            </WidgetBoundary>

            <WidgetBoundary
              id="analytics-monthly"
              title="Monthly income vs expense"
              class={styles.chartCol}
              onRetry={() => void refetchAnalytics()}
            >
              <div class={styles.chartCol}>
                <OrbitalDivider
                  id="analytics-sec-monthly"
                  label="Monthly Income vs Expense"
                  meta={String(stackedYear())}
                />
                <div class={styles.analyticsChart}>
                  <div class={`${styles.heatmapHeader} ${styles.heatmapHeaderEnd}`}>
                    <div class={styles.heatmapControls}>
                      <ExportChartButton
                        chart={monthlyChart()}
                        filename="monthly-trends"
                        variant="inline"
                      />
                    </div>
                  </div>
                  <div class={styles.chartContainer}>
                    {data()!.byMonth.length === 0 ? (
                      <div class={styles.emptyState}>No data available</div>
                    ) : (
                      <Chart
                        type="line"
                        onReady={setMonthlyChart}
                        onElementClick={openMonthlyChartHitTrace}
                        data={{
                          labels: data()!.byMonth.map((item) => monthName(item.month)),
                          datasets: [
                            {
                              label: 'Income',
                              data: data()!.byMonth.map((item) => item.income),
                              borderColor: '#22c55e',
                              backgroundColor: 'rgba(34, 197, 94, 0.1)',
                              fill: true,
                              tension: 0.4,
                            },
                            {
                              label: 'Expense',
                              data: data()!.byMonth.map((item) => item.expense),
                              borderColor: '#dc2626',
                              backgroundColor: 'rgba(220, 38, 38, 0.1)',
                              fill: true,
                              tension: 0.4,
                            },
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          scales: {
                            x: {
                              ticks: { color: chartColors().text },
                              grid: { color: chartColors().border },
                            },
                            y: {
                              beginAtZero: true,
                              ticks: {
                                callback: (value: string | number) =>
                                  formatCurrency(value as number),
                                color: chartColors().text,
                              },
                              grid: { color: chartColors().border },
                            },
                          },
                          plugins: {
                            legend: {
                              position: 'top',
                              labels: {
                                usePointStyle: true,
                                padding: 15,
                                font: { size: 12 },
                                color: chartColors().text,
                              },
                            },
                          },
                        }}
                        height={300}
                        width="100%"
                      />
                    )}
                  </div>
                </div>
              </div>
            </WidgetBoundary>
          </div>

          {/* Heatmap - Full Width */}
          <WidgetBoundary
            id="analytics-heatmap"
            title="Spending heatmap"
            error={heatmapError()}
            onRetry={() => void loadHeatmapData()}
          >
            <div class={styles.chartsFullWidth}>
              <OrbitalDivider id="analytics-sec-heatmap" label="Spending Heatmap" />
              <div class={styles.analyticsChart}>
                <div class={`${styles.heatmapHeader} ${styles.heatmapHeaderEnd}`}>
                  <div class={styles.heatmapControls}>
                    <DataScopeInfo
                      text={`Daily ${heatmapType()} totals for ${heatmapYear()}`}
                      metricKind={heatmapType()}
                      scope={heatmapScope()}
                      profiles={selectedProfileNames()}
                      tagName={activeTag()?.name ?? null}
                      onToggleIncludeExcluded={toggleIncludeExcluded}
                      alwaysShow={false}
                      testId="analytics-scope-heatmap"
                    />
                    <button
                      class={styles.exportButton}
                      onClick={() => {
                        exportSvgAsPng(heatmapContainer(), 'spending-heatmap')
                      }}
                      title="Export as PNG"
                    >
                      <svg
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width={2}
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                        />
                      </svg>
                    </button>
                    <select
                      class={styles.heatmapYearSelect}
                      value={heatmapYear()}
                      onchange={(e) => {
                        setHeatmapYear(Number(e.currentTarget.value))
                        loadHeatmapData()
                      }}
                    >
                      <For each={availableYears()}>
                        {(year) => <option value={year}>{year}</option>}
                      </For>
                    </select>
                    <select
                      class={styles.heatmapTypeSelect}
                      value={heatmapType()}
                      onchange={(e) => {
                        setHeatmapType(e.currentTarget.value as 'income' | 'expense')
                        loadHeatmapData()
                      }}
                    >
                      <option value="expense">Expenses</option>
                      <option value="income">Income</option>
                    </select>
                  </div>
                </div>
                <div
                  class={styles.chartContainer}
                  ref={setHeatmapContainer}
                  data-tour="analytics-heatmap"
                >
                  {heatmapData().size === 0 ? (
                    <div class={styles.emptyState}>No data available for this year</div>
                  ) : (
                    <D3HeatmapChart
                      data={heatmapData()}
                      year={heatmapYear()}
                      type={heatmapType()}
                      height={180}
                      onDayClick={handleHeatmapDayClick}
                      onDayTrace={openHeatmapDayTrace}
                    />
                  )}
                </div>
              </div>
            </div>
          </WidgetBoundary>

          {/* Heatmap Day Detail Modal */}
          {heatmapModal() && (
            <>
              <div class={styles.dayBackdrop} onClick={closeHeatmapModal} />
              <div class={styles.dialog}>
                {heatmapModal()!.loading ? (
                  <div style="text-align:center;padding:20px;color:var(--text-secondary);">
                    Loading...
                  </div>
                ) : (
                  <>
                    <div style="font-weight:600;font-size:14px;margin-bottom:10px;border-bottom:1px solid var(--border);padding-bottom:8px;color:var(--text);">
                      {formatDate(heatmapModal()!.dateStr, 'dayLong')} &mdash;{' '}
                      {formatAmount(heatmapModal()!.amount)}
                    </div>
                    {heatmapModal()!.note ? (
                      <p
                        style="color:var(--text-secondary);font-size:13px;"
                        data-test-id="analytics-day-note"
                      >
                        {heatmapModal()!.note}
                      </p>
                    ) : heatmapModal()!.transactions.length === 0 ? (
                      <p style="color:var(--text-secondary);font-size:13px;">
                        No {heatmapType()} transactions for this day
                      </p>
                    ) : (
                      <div style="max-height:200px;overflow-y:auto;">
                        <For each={heatmapModal()!.transactions.slice(0, 10)}>
                          {(tx: Transaction) => (
                            <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid var(--border);font-size:13px;">
                              <span style="color:var(--text);">
                                {tx.description || tx.category_name || '-'}
                              </span>
                              <span
                                style={`font-weight:600;color:${tx.type === 'income' ? 'var(--income)' : 'var(--expense)'};`}
                              >
                                {tx.type === 'income' ? '+' : '-'}
                                {formatAmount(Math.abs(tx.amount || 0))}
                              </span>
                            </div>
                          )}
                        </For>
                        {heatmapModal()!.transactions.length > 10 && (
                          <div style="padding:5px 0;font-size:12px;color:var(--text-secondary);">
                            +{heatmapModal()!.transactions.length - 10} more
                          </div>
                        )}
                      </div>
                    )}
                    <div style="display:flex;gap:8px;margin-top:12px;">
                      <button
                        type="button"
                        style="flex:1;padding:8px;background:var(--primary);color:var(--on-primary);border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;"
                        onClick={() => {
                          const modal = heatmapModal()
                          if (!modal) return
                          closeHeatmapModal()
                          window.location.hash = buildTransactionFilterHash({
                            from: modal.dateStr,
                            to: modal.dateStr,
                            type: heatmapType(),
                            trace: `${formatDate(modal.dateStr, 'dayLong')} ${heatmapType()}`,
                          })
                        }}
                      >
                        Open in Transactions
                      </button>
                      <button
                        type="button"
                        style="padding:8px 12px;background:var(--btn-secondary-bg,var(--bg-secondary));color:var(--text);border:1px solid var(--border);border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;"
                        onClick={() => {
                          const modal = heatmapModal()
                          if (!modal) return
                          closeHeatmapModal()
                          openHeatmapDayTrace(modal.dateStr, modal.amount)
                        }}
                      >
                        Trace
                      </button>
                      <button
                        type="button"
                        style="padding:8px 12px;background:var(--btn-secondary-bg,var(--bg-secondary));color:var(--text);border:1px solid var(--border);border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;"
                        onClick={closeHeatmapModal}
                      >
                        Close
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {/* Budget Flow Diagram - Full Width */}
          <WidgetBoundary
            id="analytics-flow"
            title="Budget flow"
            error={sankeyError()}
            onRetry={() => void loadSankeyData()}
          >
            <div class={styles.chartsFullWidth}>
              <OrbitalDivider id="analytics-sec-flow" label="Budget Flow Diagram" />
              <div class={styles.analyticsChart}>
                <div class={`${styles.heatmapHeader} ${styles.heatmapHeaderEnd}`}>
                  <div class={styles.heatmapControls}>
                    <DataScopeInfo
                      text={`Budget vs actual spending flow for ${sankeyMonthLabel()}`}
                      metricKind="expense"
                      scope={sankeyScope()}
                      profiles={selectedProfileNames()}
                      tagName={activeTag()?.name ?? null}
                      onToggleIncludeExcluded={toggleIncludeExcluded}
                      alwaysShow={false}
                      testId="analytics-scope-sankey"
                    />
                    <button
                      class={styles.exportButton}
                      onclick={() => {
                        exportSvgAsPng(sankeyContainer(), 'budget-flow')
                      }}
                      title="Export as PNG"
                    >
                      <svg
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width={2}
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                        />
                      </svg>
                    </button>
                    <select
                      class={styles.heatmapYearSelect}
                      value={sankeyYear()}
                      onchange={(e) => {
                        setSankeyYear(Number(e.currentTarget.value))
                        loadSankeyData()
                      }}
                    >
                      <For each={availableYears()}>
                        {(year) => <option value={year}>{year}</option>}
                      </For>
                    </select>
                    <select
                      class={styles.heatmapTypeSelect}
                      value={sankeyMonth()}
                      onchange={(e) => {
                        setSankeyMonth(Number(e.currentTarget.value))
                        loadSankeyData()
                      }}
                    >
                      {Array.from({ length: 12 }, (_, i) => (
                        <option value={i + 1}>{MONTHS_LONG[i]}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div
                  class={styles.chartContainer}
                  ref={setSankeyContainer}
                  data-tour="analytics-sankey"
                >
                  {sankeyData().nodes.length === 0 ? (
                    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:32px;color:var(--text-secondary);text-align:center;">
                      <span>No transactions for {sankeyMonthLabel()}.</span>
                      <Writable>
                        <button
                          style="padding:8px 16px;background:var(--primary);color:var(--on-primary);border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;"
                          onClick={goToBudgets}
                        >
                          Set budgets
                        </button>
                      </Writable>
                    </div>
                  ) : (
                    <>
                      <SankeyChart
                        data={sankeyData()}
                        height={400}
                        onNodeClick={openSankeyNodeTrace}
                      />
                      <Show when={!sankeyHasBudgets()}>
                        <div style="margin-top:10px;padding:10px 14px;background:var(--bg-secondary,rgba(99,102,241,0.08));border:1px solid var(--border);border-radius:8px;color:var(--text-secondary);font-size:13px;display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                          <span>
                            No budgets set for {sankeyMonthLabel()}. Showing this month's spending
                            as the budget.
                          </span>
                          <Writable>
                            <button
                              style="padding:4px 10px;background:var(--primary);color:var(--on-primary);border:none;border-radius:6px;cursor:pointer;font-size:12px;font-weight:500;"
                              onClick={goToBudgets}
                            >
                              Set budgets
                            </button>
                          </Writable>
                        </div>
                      </Show>
                    </>
                  )}
                </div>
              </div>
            </div>
          </WidgetBoundary>

          {/* Savings Rate - Full Width */}
          <WidgetBoundary
            id="analytics-savings"
            title="Savings rate"
            onRetry={() => void refetchAnalytics()}
          >
            <div class={styles.chartsFullWidth}>
              <OrbitalDivider id="analytics-sec-savings" label="Savings Rate" />
              <div class={styles.analyticsChart}>
                <div class={styles.chartContainer}>
                  <div class={styles.savingsRateDisplay}>
                    {/* Hero stat: big value with the label + period stacked beneath it — the
                      old 100px "circle" crammed the % and label side by side and wrapped. */}
                    <div class={styles.rateHero}>
                      <span class={styles.rateHeroValue}>{formatPercent(data()!.savingsRate)}</span>
                      <span class={styles.rateHeroLabel}>Savings Rate</span>
                      <span class={styles.rateHeroPeriod}>across {stackedYear()}</span>
                    </div>
                    <div class={styles.rateInfo}>
                      <div class={styles.rateRow}>
                        <span>Period Income</span>
                        <span>{formatAmount(totalIncome())}</span>
                      </div>
                      <div class={styles.rateRow}>
                        <span>Period Expenses</span>
                        <span>{formatAmount(totalExpense())}</span>
                      </div>
                      <div class={styles.rateRow}>
                        <span>Period Savings</span>
                        <span
                          class={
                            data()!.savingsRate >= 20
                              ? styles.good
                              : data()!.savingsRate >= 10
                                ? styles.fair
                                : styles.poor
                          }
                        >
                          {formatAmount(totalIncome() - totalExpense())}
                        </span>
                      </div>
                      <div class={styles.rateRow}>
                        <span>Avg Monthly Savings</span>
                        <span>
                          {formatAmount(
                            (totalIncome() - totalExpense()) /
                              Math.max((data()?.byMonth || []).length, 1)
                          )}
                        </span>
                      </div>
                      <div class={styles.rateRow}>
                        <span>Projected Annual Savings</span>
                        <span class={styles.rateValue}>
                          {formatAmount(
                            ((totalIncome() - totalExpense()) /
                              Math.max((data()?.byMonth || []).length, 1)) *
                              12
                          )}
                        </span>
                      </div>
                      <div class={styles.rateRow}>
                        <span>Status vs 20% Target</span>
                        <span
                          class={`${styles.rateStatus} ${data()!.savingsRate >= 20 ? styles.good : data()!.savingsRate >= 10 ? styles.fair : styles.poor}`}
                        >
                          {data()!.savingsRate >= 20
                            ? 'Above target'
                            : data()!.savingsRate >= 10
                              ? 'Below target'
                              : 'Critical'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div class={styles.savingsTips}>
                    <h4>Tips to Improve Savings</h4>
                    <ul>
                      {data()!.savingsRate < 20 && (
                        <li>
                          <strong>Reduce discretionary spending:</strong> Review subscriptions and
                          optional expenses
                        </li>
                      )}
                      {data()!.savingsRate < 10 && (
                        <>
                          <li>
                            <strong>Increase income:</strong> Consider side gigs or ask for a raise
                          </li>
                          <li>
                            <strong>Lower bills:</strong> Compare insurance rates and reduce energy
                            usage
                          </li>
                        </>
                      )}
                      <li>
                        <strong>Use the 50/30/20 rule:</strong> 50% needs, 30% wants, 20% savings
                      </li>
                      <li>
                        <strong>Build an emergency fund:</strong> Start with 3-6 months of expenses
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </WidgetBoundary>

          {/* Top Categories Breakdown - Full Width */}
          <WidgetBoundary
            id="analytics-top-categories"
            title="Top categories"
            onRetry={() => void refetchAnalytics()}
          >
            {data()!.byCategory.length > 0 && (
              <div class={styles.chartsFullWidth}>
                <OrbitalDivider
                  id="analytics-sec-top-categories"
                  label="Top Categories Breakdown"
                  meta={String(stackedYear())}
                  info={`Top ${data()!.byCategory.length} ${categoryType()} categories of ${stackedYear()}, ranked by yearly total. Follows the year selected on the Category Trends chart.`}
                />
                <div class={styles.analyticsChart}>
                  <div class={styles.chartContainer}>
                    <div class={styles.categoryBars}>
                      {(() => {
                        const total =
                          data()!.byCategory.reduce(
                            (s: number, c: { amount: number }) => s + c.amount,
                            0
                          ) || 1
                        return (
                          <For each={data()!.byCategory}>
                            {(item) => {
                              const pct = ((item.amount / total) * 100).toFixed(1)
                              return (
                                <div
                                  class={styles.categoryBarItem}
                                  {...useTraceTrigger({
                                    onTrace: () => {
                                      openCategoryOrbitTrace({
                                        name: item.category_name,
                                        amount: item.amount,
                                        share: item.amount / total,
                                        color: item.category_color || 'var(--primary)',
                                        isOther: false,
                                      })
                                    },
                                    title: `Trace ${item.category_name}`,
                                  })}
                                >
                                  <div class={styles.barInfo}>
                                    <div class={styles.barName}>{item.category_name}</div>
                                    <div class={styles.barPercent}>{pct}%</div>
                                  </div>
                                  <div class={styles.barTrack}>
                                    <div
                                      class={styles.barFill}
                                      style={{ width: `${Math.min(Number(pct), 100)}%` }}
                                    />
                                  </div>
                                  <div class={styles.barAmount}>{formatAmount(item.amount)}</div>
                                </div>
                              )
                            }}
                          </For>
                        )
                      })()}
                    </div>
                    {/* Averages */}
                    <div
                      style={{
                        margin: '20px 0 0',
                        display: 'flex',
                        gap: '20px',
                        'flex-wrap': 'wrap',
                        'border-top': '1px solid var(--border)',
                        'padding-top': '16px',
                      }}
                    >
                      {(() => {
                        const total = data()!.byCategory.reduce(
                          (s: number, c: { amount: number }) => s + c.amount,
                          0
                        )
                        const count = data()!.byCategory.length
                        const avg = count > 0 ? total / count : 0
                        // Divide by the period the data actually covers: full months/days
                        // for past years, elapsed months/days for the current year
                        // (the old hardcoded /6 and /30 were wrong for any year view).
                        const year = stackedYear()
                        const now = new Date()
                        const isCurrentYear = year === now.getFullYear()
                        const isLeap = (y: number) =>
                          (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
                        const dayOfYear = Math.floor(
                          (now.getTime() - new Date(year, 0, 0).getTime()) / 86400000
                        )
                        const monthsCovered = Math.max(1, isCurrentYear ? now.getMonth() + 1 : 12)
                        const daysCovered = Math.max(
                          1,
                          isCurrentYear ? dayOfYear : isLeap(year) ? 366 : 365
                        )
                        const monthly = total / monthsCovered
                        const daily = total / daysCovered
                        return (
                          <>
                            <div>
                              <div class={styles.statLabel}>
                                Total {categoryType()}
                                <InfoTip
                                  text={`Sum of the top ${count} ${categoryType()} categories in ${year}`}
                                />
                              </div>
                              <div class={styles.statValue}>{formatAmount(total)}</div>
                            </div>
                            <div>
                              <div class={styles.statLabel}>
                                Monthly Average
                                <InfoTip
                                  text={`Total ÷ ${monthsCovered} month${monthsCovered === 1 ? '' : 's'}${isCurrentYear ? ` elapsed in ${year}` : ` of ${year}`}`}
                                />
                              </div>
                              <div class={styles.statValue}>{formatAmount(monthly)}</div>
                            </div>
                            <div>
                              <div class={styles.statLabel}>
                                Daily Average
                                <InfoTip
                                  text={`Total ÷ ${daysCovered} day${daysCovered === 1 ? '' : 's'}${isCurrentYear ? ` elapsed in ${year}` : ` of ${year}`}`}
                                />
                              </div>
                              <div class={styles.statValue}>{formatAmount(daily)}</div>
                            </div>
                            <div>
                              <div class={styles.statLabel}>
                                Per-Category Avg
                                <InfoTip text={`Total ÷ ${count} categories shown`} />
                              </div>
                              <div class={styles.statValue}>{formatAmount(avg)}</div>
                            </div>
                          </>
                        )
                      })()}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </WidgetBoundary>

          {/* Recent Transactions */}
          <WidgetBoundary
            id="analytics-recent"
            title="Recent transactions"
            onRetry={() => void refetchAnalytics()}
          >
            <Show
              when={!activeIsTotalsOnly()}
              fallback={<TotalsOnlyNote id="analytics-recent" title="Recent transactions" />}
            >
              <div class={styles.analyticsRecent}>
                <OrbitalDivider id="analytics-sec-recent" label="Recent Transactions" />
                <div class={styles.transactionList}>
                  <For each={data()!.recentTransactions}>
                    {(tx: Transaction) => (
                      <div class={styles.transactionItem}>
                        <div
                          class={styles.transactionIcon}
                          style={{
                            background: tx.type === 'expense' ? 'var(--danger)' : 'var(--income)',
                          }}
                        >
                          {tx.type === 'expense' ? '↓' : '↑'}
                        </div>
                        <div class={styles.transactionDetails}>
                          <div class={styles.transactionName}>{tx.description}</div>
                          <div class={styles.transactionMeta}>
                            {formatDate(tx.date)} • {tx.category_name || 'No category'}
                          </div>
                        </div>
                        <div
                          class={`${styles.transactionAmount} ${tx.type === 'expense' ? styles.expense : styles.income}`}
                        >
                          {tx.type === 'expense' ? '-' : '+'}
                          {formatAmount(tx.amount)}
                        </div>
                      </div>
                    )}
                  </For>
                </div>
                <div class={styles.viewAllLink}>
                  <a href="#transactions">View All Transactions →</a>
                </div>
              </div>
            </Show>
          </WidgetBoundary>
        </>
      )}
      <TraceDrawer trace={activeTrace()} onClose={() => setTrace(null)} />
    </div>
  )
}
