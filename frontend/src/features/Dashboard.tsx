/**
 * Dashboard Component
 */

import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  Show,
  untrack,
} from 'solid-js'
import { parseTagIdParam } from '../../../shared/tagFilter'
import BadgeRail from '../components/BadgeRail'
import { getCategorySvg } from '../components/CategoryIcon'
import { ChartErrorBoundary } from '../components/ChartErrorBoundary'
import ChartWrapper from '../components/ChartWrapper'
import BudgetAlertsCard from '../components/Dashboard/BudgetAlertsCard'
import CategoryOrbits from '../components/Dashboard/CategoryOrbits'
import OverviewDeck from '../components/Dashboard/OverviewDeck'
import RecurringInsightsCard from '../components/Dashboard/RecurringInsightsCard'
import SavingsGauge from '../components/Dashboard/SavingsGauge'
import Sparkline from '../components/Dashboard/Sparkline'
import { DashboardSettings } from '../components/DashboardSettings'
import DataScopeInfo from '../components/DataScopeInfo'
import DashboardNextStep from '../components/guidance/DashboardNextStep'
import PageTitle from '../components/PageTitle'
import PeriodBar from '../components/PeriodBar'
import { SkeletonCard, SkeletonChart } from '../components/Skeleton'
import TraceDrawer from '../components/TraceDrawer'
import { TotalsOnlyNote, WidgetBoundary } from '../components/WidgetBoundary'
import { api, apiHouseholdGet, formatCurrency, formatDate, getLocalCurrency } from '../core/api'
import { householdProfileIds } from '../core/apiProfileScope'
import { getProfileVersion, useAppState } from '../core/appStore'
import { circlesProfileName } from '../core/circlesProfile'
import { gaugeInTail, hasFixedSpot, loadWidgetPrefs } from '../core/dashboardWidgets'
import { entityVersion } from '../core/dataVersions'
import { gettingStartedKnown, gettingStartedRecord } from '../core/gettingStarted'
import { useGuidance } from '../core/guidance'
import { withinTime } from '../core/loadFailure'
import { gatedSource, refetchOnActive } from '../core/pageVisibility'
import { usePeriod } from '../core/periodStore'
import { activeIsTotalsOnly } from '../core/profileAccess'
import { adoptBrowserGoal } from '../core/savingsGoal'
import { spotlightActive, spotlightStep, tourSteps } from '../core/spotlightStore'
import { theme } from '../core/theme'
import { dialogFocus } from '../utils/dialogFocus'
import { localToday, monthPeriod, periodsEqual, toRange, toYYYYMM } from '../utils/period'
import { useTraceTrigger } from '../utils/useTraceTrigger'
import { daysToDue, dueDateLabel, dueInWords, nextDue } from './billDue'
import {
  emptyMonthNote,
  latestMonthWithEntries,
  monthChange,
  takeWeekOneMonth,
} from './dashboardMonth'
import styles from './DashboardPage.module.css'
import { widgetTitle } from './dashboardWidgetTitles'
import { matchBrand } from './subscriptionBrands'
import type { DataScopeSummary } from '../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../shared/transactionFilterUrl'
import type { ChartElementHit } from '../components/Chart'
import type { CategoryOrbitSelection } from '../components/Dashboard/CategoryOrbits'
import type { SankeyNodeHit } from '../components/SankeyChart'
import type { CalcTrace, TraceBreakdownItem } from '../components/TraceDrawer'
import type * as Models from '../types/models'
import type { SankeyData } from '../types/models'
import type { Period } from '../utils/period'
import type { ChartMonth } from './dashboardMonth'

// Format money in the user's selected currency (not the EUR default of formatCurrency).
const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

// The 'deck-*' ids form the Direction A overview deck (a fixed bento at the
// top of the page, rendered by OverviewDeck); they support show/hide but not
// reordering. Everything after them is the scroll-down tail, reorderable as
// before.
/** The widgets under Show more built from /api/dashboard: Try again reloads it for them. */
const METRICS_WIDGETS = new Set([
  'category-chart',
  'recent-transactions',
  'upcoming-bills',
  'income-vs-expenses',
])

export default function Dashboard() {
  const state = useAppState()
  const { period, helpers, setPeriod } = usePeriod()
  // Month/year and the "all time" flag derive from the global focus period.
  const focus = () => {
    const [y, m] = toYYYYMM(period()).split('-').map(Number)
    return { year: y, month: m } // month is 1-based
  }
  const month = () => focus().month
  const year = () => focus().year
  const [metrics, setMetrics] = createSignal<Models.DashboardMetrics | null>(null)
  // What each of the page's own reads failed with, for the widgets built from it to show in their
  // place (WidgetBoundary). Null while it holds.
  const [metricsError, setMetricsError] = createSignal<unknown>(null)
  const [chartsError, setChartsError] = createSignal<unknown>(null)
  const [netWorthError, setNetWorthError] = createSignal<unknown>(null)
  const [sankeyError, setSankeyError] = createSignal<unknown>(null)
  const [monthlyData, setMonthlyData] = createSignal<Models.DashboardChartData | null>(null)
  /** Load the figures again: Try again in a widget built from them. */
  const retryMetrics = () => {
    void refreshDashboard()
  }
  const [chartsScope, setChartsScope] = createSignal<DataScopeSummary | null>(null)
  const [sankeyScope, setSankeyScope] = createSignal<DataScopeSummary | null>(null)
  const [includeExcluded, setIncludeExcluded] = createSignal(false)
  const toggleIncludeExcluded = () => setIncludeExcluded((v) => !v)
  const readDashboardHashTagId = (): number | null => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== '' && route !== 'dashboard') return null
    if (q < 0) return null
    const params = new URLSearchParams(raw.slice(q + 1))
    return parseTagIdParam(params.get('tag') ?? params.get('tagId'))
  }
  const [selectedTagId, setSelectedTagId] = createSignal<number | null>(readDashboardHashTagId())
  // The tag joins whatever else the address holds: the period store keeps the period there
  // (`#dashboard?period=2026-07&tag=3`), and a replaceState fires no hashchange to put it back.
  const syncDashboardTagHash = (id: number | null) => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== '' && route !== 'dashboard') return
    const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
    params.delete('tagId')
    if (id !== null) params.set('tag', String(id))
    else params.delete('tag')
    const query = params.toString()
    const next = query ? `#dashboard?${query}` : '#dashboard'
    if (window.location.hash !== next) {
      history.replaceState(history.state, '', next)
    }
  }
  const onDashboardHashChange = () => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== '' && route !== 'dashboard') {
      setTrace(null)
      return
    }
    const fromHash = readDashboardHashTagId()
    if (fromHash !== null) setSelectedTagId(fromHash)
  }
  window.addEventListener('hashchange', onDashboardHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', onDashboardHashChange)
  })
  createEffect(() => {
    syncDashboardTagHash(selectedTagId())
  })
  const [tagsResource] = createResource(
    gatedSource('dashboard', () => [state.profileVersion, entityVersion('tags')].join('|')),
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
  /** The charts' months, each present once it holds an entry: what the week-one month reads. */
  const [chartMonths, setChartMonths] = createSignal<ChartMonth[] | null>(null)

  // Human-readable label for the currently selected dashboard period
  const periodText = () => helpers.label(period())

  // Interactive calculation trace drawer (click, right-click, or 450ms long-press)
  const [trace, setTrace] = createSignal<CalcTrace | null>(null)
  const periodFilter = (): TransactionFilterParams => {
    const p = period()
    if (p.preset === 'all') return { period: 'all' }
    const range = toRange(p)
    return { from: range.from, to: range.to }
  }
  const monthBounds = (y: number, m: number): { from: string; to: string } => {
    const mm = String(m).padStart(2, '0')
    const lastDay = new Date(y, m, 0).getDate()
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` }
  }
  const expenseBreakdown = (): TraceBreakdownItem[] => {
    const rows = metrics()?.expenseByCategory ?? []
    const total = rows.reduce((s: number, r: any) => s + Number(r.amount ?? r.total ?? 0), 0)
    const pf = periodFilter()
    return rows.slice(0, 8).map((item: any) => {
      const amount = Number(item.amount ?? item.total ?? 0)
      const pct = total > 0 ? `${((amount / total) * 100).toFixed(1)}%` : undefined
      const catId = typeof item.category_id === 'number' ? item.category_id : undefined
      const catName = item.category_name || 'Uncategorized'
      return {
        label: catName,
        value: money(amount),
        share: pct,
        dotColor: item.category_color || undefined,
        filter: {
          ...pf,
          type: 'expense',
          ...(catId ? { categoryId: catId } : { category: catName }),
        },
      }
    })
  }
  const traceCardProps = (build: () => CalcTrace) =>
    useTraceTrigger({
      onTrace: () => {
        setTrace(build())
      },
      title: 'Click, right-click, or press and hold to trace this calculation',
    })

  const openCategoryTrace = (cat: CategoryOrbitSelection) => {
    const pf = periodFilter()
    const filter: TransactionFilterParams = cat.isOther
      ? { ...pf, type: 'expense' }
      : {
          ...pf,
          type: 'expense',
          ...(cat.categoryId ? { categoryId: cat.categoryId } : { category: cat.name }),
        }
    setTrace({
      title: cat.name,
      subtitle: `Spending in ${periodText()}`,
      formula: `Sum of ${cat.name} expenses in ${periodText()}\n= ${money(cat.amount)} (${(cat.share * 100).toFixed(1)}% of period spending)`,
      scope: [`Period: ${periodText()}`, 'Type: expense', `Category: ${cat.name}`],
      inputs: [
        { label: 'Category', value: cat.name },
        { label: 'Amount', value: money(cat.amount) },
        { label: 'Share', value: `${(cat.share * 100).toFixed(1)}%` },
      ],
      filter,
    })
  }

  const openSankeyNodeTrace = (node: SankeyNodeHit) => {
    const bounds = monthBounds(year(), month())
    const isCategoryNode = node.category === 'category'
    const filter: TransactionFilterParams = isCategoryNode
      ? { ...bounds, type: 'expense', category: node.name }
      : { ...bounds, type: 'expense' }
    setTrace({
      title: node.name,
      subtitle: `Cash flow · ${periodText()}`,
      formula: `Cash flow through "${node.name}" in ${periodText()}\n= ${money(node.value)}`,
      scope: [
        `Period: ${periodText()}`,
        'Type: expense',
        ...(isCategoryNode ? [`Category: ${node.name}`] : []),
      ],
      inputs: [
        { label: 'Flow node', value: node.name },
        { label: 'Amount', value: money(node.value) },
      ],
      filter,
    })
  }

  const openHeatmapCellTrace = (info: {
    year: number
    month: number
    week: number
    amount: number
  }) => {
    const mm = String(info.month).padStart(2, '0')
    const startDay = (info.week - 1) * 7 + 1
    const lastDayOfMonth = new Date(info.year, info.month, 0).getDate()
    const endDay = info.week >= 5 ? lastDayOfMonth : Math.min(lastDayOfMonth, info.week * 7)
    const from = `${info.year}-${mm}-${String(startDay).padStart(2, '0')}`
    const to = `${info.year}-${mm}-${String(endDay).padStart(2, '0')}`
    const rangeLabel = `${formatDate(from)} – ${formatDate(to)}`
    setTrace({
      title: `Week ${info.week} Spending`,
      subtitle: rangeLabel,
      formula: `Sum of expense transactions from ${rangeLabel}\n= ${money(info.amount)}`,
      scope: [`Range: ${rangeLabel}`, 'Type: expense'],
      inputs: [
        { label: 'Window', value: rangeLabel },
        { label: 'Total spent', value: money(info.amount) },
      ],
      filter: { from, to, type: 'expense' },
    })
  }

  const openCashFlowHitTrace = (hit: ChartElementHit) => {
    const monthRow = monthlyData()?.months?.[hit.index]
    if (!monthRow) return
    const [yStr, mStr] = monthRow.month.split('-')
    const bounds = monthBounds(Number(yStr), Number(mStr))
    const txType = hit.datasetIndex === 0 ? 'income' : 'expense'
    const label = formatDate(monthRow.month, 'monthLong')
    setTrace({
      title: `${txType === 'income' ? 'Income' : 'Expenses'} · ${label}`,
      subtitle: 'Cash Flow (12 Months)',
      formula: `Sum of ${txType} transactions in ${label}\n= ${money(hit.value)}`,
      scope: [`Month: ${label}`, `Type: ${txType}`],
      inputs: [
        { label: 'Month', value: label },
        { label: 'Income', value: money(monthRow.income || 0) },
        { label: 'Expenses', value: money(monthRow.expense || 0) },
      ],
      filter: { ...bounds, type: txType },
    })
  }

  const buildNetWorthTrace = (): CalcTrace => ({
    title: 'Net Worth',
    subtitle: 'Current balance across all accounts',
    formula: `Sum of all account balances (current)\n= ${money(metrics()!.balance)}`,
    scope: ['All accounts in the selected profiles', 'Current balances (not period-filtered)'],
    inputs: [
      { label: 'Value', value: money(metrics()!.balance) },
      { label: 'Scope', value: 'All accounts in the selected profiles' },
    ],
    filter: { period: 'all' },
    note: 'Account balances update with every transaction and are not filtered by the selected period.',
  })

  const buildIncomeTrace = (): CalcTrace => ({
    title: 'Income',
    subtitle: periodText(),
    formula: `Sum of income transactions in ${periodText()}\n= ${money(metrics()!.totalIncome)}`,
    scope: [`Period: ${periodText()}`, 'Type: income'],
    inputs: [
      { label: 'Period', value: periodText() },
      { label: 'Total', value: money(metrics()!.totalIncome) },
    ],
    filter: { ...periodFilter(), type: 'income' },
    note: 'Includes income transactions in the selected period and active scope.',
  })

  const buildExpensesTrace = (): CalcTrace => ({
    title: 'Expenses',
    subtitle: periodText(),
    formula: `Sum of expense transactions in ${periodText()}\n= ${money(metrics()!.totalExpenses)}`,
    scope: [`Period: ${periodText()}`, 'Type: expense'],
    inputs: [
      { label: 'Period', value: periodText() },
      { label: 'Total', value: money(metrics()!.totalExpenses) },
    ],
    breakdown: expenseBreakdown(),
    filter: { ...periodFilter(), type: 'expense' },
    note: 'Includes expense transactions in the selected period and active scope.',
  })

  const buildBalanceTrace = (): CalcTrace => {
    const pf = periodFilter()
    return {
      title: 'Balance',
      subtitle: periodText(),
      formula: `Income − Expenses for ${periodText()}\n= ${money(metrics()!.totalIncome)} − ${money(metrics()!.totalExpenses)}\n= ${money(metrics()!.totalIncome - metrics()!.totalExpenses)}`,
      scope: [`Period: ${periodText()}`, 'Includes income and expenses'],
      inputs: [
        { label: 'Period', value: periodText() },
        { label: 'Income', value: money(metrics()!.totalIncome) },
        { label: 'Expenses', value: money(metrics()!.totalExpenses) },
      ],
      breakdown: [
        {
          label: 'Income',
          value: money(metrics()!.totalIncome),
          dotColor: 'var(--income)',
          filter: { ...pf, type: 'income' },
        },
        {
          label: 'Expenses',
          value: money(metrics()!.totalExpenses),
          dotColor: 'var(--expense)',
          filter: { ...pf, type: 'expense' },
        },
      ],
      filter: pf,
    }
  }
  const activeTrace = createMemo<CalcTrace | null>(() => {
    const raw = trace()
    if (!raw) return null
    if (raw.title === 'Net Worth') return raw
    const tag = activeTag()
    const ds = metrics()?.dataScope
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
  const [showSettingsModal, setShowSettingsModal] = createSignal(false)
  // DashboardSettings registers its reset and save actions here so the modal header can host
  // both buttons without this file knowing how either one works.
  const [resetViews, setResetViews] = createSignal<(() => void) | null>(null)
  const [saveViews, setSaveViews] = createSignal<(() => void) | null>(null)

  // The overview deck is the default view; the classic charts + widgets live
  // below a "show more" toggle (choice persisted).
  const [showMore, setShowMore] = createSignal(localStorage.getItem('dashboard_showMore') === '1')
  const toggleShowMore = () => {
    const next = !showMore()
    setShowMore(next)
    localStorage.setItem('dashboard_showMore', next ? '1' : '0')
  }

  // The tour's Charts step points at the charts below Show more, which a new account has never
  // opened: the step found nothing and showed its missing-target notice. Open them when the tour
  // gets there. Not saved: the toggle remembers what the person chose, and the tour did not choose.
  createEffect(() => {
    if (!spotlightActive()) return
    const step = tourSteps()[spotlightStep()]
    if (step?.targetSelector === '[data-tour="dashboard-charts"]') setShowMore(true)
  })

  const prefs = loadWidgetPrefs()
  const [visibleWidgets, setVisibleWidgets] = createSignal<string[]>(prefs.visible)
  const [widgetOrder, setWidgetOrder] = createSignal<string[]>(prefs.order)

  // The circles: Your next step in Getting started's place, and the savings gauge's 12 months.
  const guidance = useGuidance('dashboard')
  // Both are the active profile's, while the cards around them add up the profiles selected: with
  // more than one, they name theirs. The selection is stored, and every change to it bumps the
  // profile version (App's applyProfileSelection, Settings > Household).
  const circlesProfile = createMemo(() => {
    void getProfileVersion()
    const view = guidance()
    return view ? circlesProfileName(view.profileId, householdProfileIds(), state.profiles) : null
  })
  const selectedProfileNames = createMemo(() => {
    void getProfileVersion()
    const ids = householdProfileIds()
    return ids
      .map((id) => state.profiles.find((p) => p.id === id)?.name)
      .filter((name): name is string => Boolean(name))
  })
  // A goal this browser kept before goals were the profile's moves to the first profile here.
  createEffect(() => {
    const view = guidance()
    if (view) void adoptBrowserGoal(view)
  })

  // Week one (review M6): while Getting started shows, a Dashboard opened on this month with
  // nothing in it opens on the latest month that has entries instead, and says so. Decided once a
  // session, and only on the month the app opened on: a month the person chose stays. Nothing is
  // decided while Getting started is not showing (setup still open), nor while no month has an
  // entry yet (the import's figures still on their way). The period is the app's, so the other
  // pages follow, as when the person moves it.
  const [emptyMonth, setEmptyMonth] = createSignal<{ note: string; shown: Period } | null>(null)
  createEffect(() => {
    const months = chartMonths()
    const view = guidance()
    if (months === null || view === null || !gettingStartedKnown()) return
    if (gettingStartedRecord()?.hidden !== false || view.facts.firm) return
    untrack(() => {
      const current = localToday().slice(0, 7)
      const p = period()
      const chosen = p.mode !== 'month' || toYYYYMM(p) !== current
      const latest = chosen ? null : latestMonthWithEntries(months, current)
      const hasThisMonth = months.some((m) => m.month === current)
      if (!chosen && latest === null && !hasThisMonth) return
      if (!takeWeekOneMonth() || latest === null) return
      const shown = monthPeriod(Number(latest.slice(0, 4)), Number(latest.slice(5, 7)) - 1)
      setEmptyMonth({ note: emptyMonthNote(current, latest), shown })
      setPeriod(shown)
    })
  })
  const emptyMonthLine = () => {
    const jumped = emptyMonth()
    return jumped && periodsEqual(period(), jumped.shown) ? jumped.note : null
  }

  // Everything follows the global focus period (and profile) — but only while this
  // page is visible. A hidden Dashboard is marked stale and refetches once when next
  // shown, instead of fanning out alongside every other mounted keep-alive page.
  // Month/year modes show the full net-worth trend; range/preset windows filter it.
  // The figures also follow every write that moves them, from any page and on resume:
  // `dashboard` is bumped by the writes the fan-out table routes here (transactions,
  // bills, categories, budgets, imports), and the net worth and account list are
  // account balances, so an account edit counts too.
  refetchOnActive(
    'dashboard',
    () => [
      period(),
      state.profileVersion,
      entityVersion('dashboard'),
      entityVersion('accounts'),
      includeExcluded(),
      selectedTagId(),
    ],
    () => {
      void refreshDashboard()
    }
  )

  // Fetch both halves, then commit the signals together — a single visual wave across
  // the deck instead of each widget repainting whenever its own fetch happens to land. A read that
  // fails leaves its error for the widgets built from it; the others render what they got.
  // Each read lands on its own as it answers: a slow one holds back only the widgets built from it.
  const refreshDashboard = async () => {
    const p = period()
    const chartRange = p.mode === 'range' && p.preset !== 'all' ? toRange(p) : undefined
    await Promise.all([
      fetchDashboardMetrics().then((dash) => {
        batch(() => {
          if (dash.ok) setMetrics(dash.value)
          setMetricsError(dash.ok ? null : dash.error)
        })
      }),
      fetchMonthlyData(chartRange?.from, chartRange?.to).then((monthly) => {
        batch(() => {
          if (monthly.data) {
            setMonthlyData(monthly.data)
            setChartMonths(monthly.data.months ?? null)
          }
          setChartsError(monthly.chartsError)
          setNetWorthError(monthly.netWorthError)
        })
      }),
    ])
  }

  const fetchDashboardMetrics = async (): Promise<
    { ok: true; value: Models.DashboardMetrics } | { ok: false; error: unknown }
  > => {
    try {
      const p = period()
      const isAll = p.preset === 'all'
      // Month mode passes month/year (keeps month-over-month deltas); range/year
      // modes pass an explicit date window.
      let dateFrom: string | undefined
      let dateTo: string | undefined
      if (!isAll && p.mode !== 'month') {
        const r = toRange(p)
        dateFrom = r.from
        dateTo = r.to
      }
      const value = await withinTime(
        api.getDashboard(
          month(),
          year(),
          dateFrom,
          dateTo,
          isAll,
          includeExcluded(),
          selectedTagId()
        )
      )
      return { ok: true, value }
    } catch (error) {
      return { ok: false, error }
    }
  }

  /**
   * The charts' series: monthly income and expenses (/api/dashboard/charts) and the net-worth
   * timeline (/api/dashboard/net-worth). Read apart, so one failing leaves the other's charts up.
   */
  const fetchMonthlyData = async (
    dateFrom?: string,
    dateTo?: string
  ): Promise<{
    data: Models.DashboardChartData | null
    chartsError: unknown
    netWorthError: unknown
  }> => {
    const [chartsRead, netWorthRead] = await Promise.allSettled([
      withinTime(api.getDashboardCharts(12, includeExcluded(), selectedTagId())),
      withinTime(api.getNetWorth()),
    ])
    const chartsData = chartsRead.status === 'fulfilled' ? chartsRead.value : null
    const netWorthData = netWorthRead.status === 'fulfilled' ? netWorthRead.value : null
    let chartsError: unknown = chartsRead.status === 'rejected' ? chartsRead.reason : null
    let netWorthError: unknown = netWorthRead.status === 'rejected' ? netWorthRead.reason : null
    setChartsScope(chartsData?.dataScope ?? null)
    let timeline: { month: string; balance: number }[] = []
    if (netWorthData && !Array.isArray(netWorthData.timeline)) {
      netWorthError = new Error('API Response Validation failed for /dashboard/net-worth')
    } else if (netWorthData) {
      timeline = netWorthData.timeline
      if (dateFrom && dateTo) {
        timeline = timeline.filter((t) => {
          const [y, m] = t.month.split('-')
          const tDate = `${y}-${m.padStart(2, '0')}-01`
          const fromKey = `${dateFrom.slice(0, 7)}-01`
          const toKey = `${dateTo.slice(0, 7)}-31`
          return tDate >= fromKey && tDate <= toKey
        })
      }
    }
    let monthly: NonNullable<Models.DashboardChartData['months']> = []
    if (chartsData && chartsData.monthly !== undefined && !Array.isArray(chartsData.monthly)) {
      chartsError = new Error('API Response Validation failed for /dashboard/charts')
    } else {
      monthly = chartsData?.monthly ?? []
    }
    if (chartsError !== null && netWorthError !== null) {
      return { data: null, chartsError, netWorthError }
    }
    const fmtMonth = (month: string) => formatDate(month, 'month')
    // Real monthly income/expense stats (the net-worth timeline only knows
    // net change, which zeroes out whichever side is smaller).
    return {
      data: {
        months: monthly,
        labels: timeline.map((t) => fmtMonth(t.month)),
        monthlyLabels: monthly.map((m) => fmtMonth(m.month)),
        income: monthly.map((m) => m.income || 0),
        expenses: monthly.map((m) => m.expense || 0),
        netWorth: timeline.map((t) => t.balance),
      },
      chartsError,
      netWorthError,
    }
  }

  /**
   * A card's change against the month before, in money and named (review M6): "↓€2,350.00 vs
   * October" for a month, where it read "↓2350.00 vs last month". A range or a year compares its
   * last month with the one before, as it did, under the words it had.
   */
  const MonthChangeLine = (props: { delta: number }) => {
    const change = () => monthChange(props.delta, toYYYYMM(period()), getLocalCurrency())
    return (
      <div class={styles.metricDelta} data-test-id="dashboard-metric-change">
        <span
          class={
            change().direction === 'up'
              ? styles.positive
              : change().direction === 'down'
                ? styles.negative
                : styles.neutral
          }
        >
          {change().arrow}
          {change().amount}
        </span>
        <span class={styles.metricDeltaLabel}>
          {period().mode === 'month' ? change().against : 'vs last month'}
        </span>
      </div>
    )
  }

  const showSettings = () => setShowSettingsModal(true)

  const handleSettingsSave = () => {
    const prefs = loadWidgetPrefs()
    setVisibleWidgets(prefs.visible)
    setWidgetOrder(prefs.order)
    setShowSettingsModal(false)
  }

  const isWidgetVisible = (id: string) => visibleWidgets().includes(id)

  // The tour's Summary metrics step points at the metric cards, which a person can hide in Views:
  // the step then found nothing and showed its missing-target notice. Show them while the tour is
  // on that step, and only then. Not saved: Views stores what the person chose, and the tour did
  // not choose.
  const tourOnMetrics = () =>
    spotlightActive() &&
    tourSteps()[spotlightStep()]?.targetSelector === '[data-tour="dashboard-metrics"]'

  // Cash-flow Sankey (income → categories) for the selected month — the same
  // instrument as on Analytics, following the dashboard's period navigator.
  const [sankeyData, setSankeyData] = createSignal<SankeyData | null>(null)
  // The sankey read, kept per URL so an answer for an older month cannot land over a newer one.
  let sankeyUrl = ''

  function loadSankey(url: string) {
    sankeyUrl = url
    withinTime(
      apiHouseholdGet<{
        nodes: SankeyData['nodes']
        links: SankeyData['links']
        dataScope?: DataScopeSummary
      }>(url)
    )
      .then((res) => {
        if (url !== sankeyUrl) return
        setSankeyData({ nodes: res.nodes || [], links: res.links || [] })
        setSankeyScope(res.dataScope ?? null)
        setSankeyError(null)
      })
      .catch((error: unknown) => {
        if (url !== sankeyUrl) return
        setSankeyData(null)
        setSankeyScope(null)
        setSankeyError(error)
      })
  }
  // Sankey follows the focus month + profile, gated on visibility like the rest, and
  // every write it draws: spending (through the `analytics` fan-out) and the budgets it
  // splits that spending against.
  refetchOnActive(
    'dashboard',
    () => [
      year(),
      month(),
      state.profileVersion,
      entityVersion('analytics'),
      entityVersion('budgets'),
      includeExcluded(),
      selectedTagId(),
    ],
    () => {
      const y = year()
      const m = month()
      const excl = includeExcluded() ? '&include_excluded=1' : ''
      const tagQ = selectedTagId() ? `&tagId=${selectedTagId()}` : ''
      loadSankey(`/api/analytics/sankey?year=${y}&month=${m}${excl}${tagQ}`)
    }
  )

  const renderWidget = (id: string) => {
    switch (id) {
      // Here only where the order puts it among these widgets; otherwise under the metrics.
      case 'savings-gauge':
        if (!gaugeInTail(widgetOrder())) return null
        // The gauge works its months out from single transactions, which the owner keeps.
        if (activeIsTotalsOnly()) return <TotalsOnlyNote id={id} title={widgetTitle(id)} />
        return <SavingsGauge view={guidance()} profile={circlesProfile()} />
      case 'budget-alerts':
        // Each alert is one budget of the owner's: on a profile shared as totals only, the budget
        // radar above shows the totals, and the rows stay with the owner.
        if (activeIsTotalsOnly()) return <TotalsOnlyNote id={id} title={widgetTitle(id)} />
        return (
          <div class={styles.widgetCard}>
            <div class={styles.widgetHeader}>
              <div class={styles.widgetTitle}>Budget Alerts</div>
              <a href="#budgets" class={styles.widgetLink}>
                View All
              </a>
            </div>
            <BudgetAlertsCard />
          </div>
        )
      case 'category-chart':
        return (
          <div class={styles.card}>
            <div class={styles.cardHeader}>
              <div class={styles.cardTitle}>Spending by Category</div>
              <a href="#analytics" class={styles.widgetLink}>
                Trends →
              </a>
            </div>
            <ChartErrorBoundary title="Spending by Category chart">
              <CategoryOrbits
                categories={(metrics()!.expenseByCategory || []).map((item: any) => ({
                  category_id: item.category_id,
                  category_name: item.category_name,
                  category_color: item.category_color,
                  amount: item.amount ?? item.total ?? 0,
                }))}
                periodText={periodText()}
                onSelectCategory={openCategoryTrace}
              />
            </ChartErrorBoundary>
          </div>
        )
      case 'recent-transactions':
        if (activeIsTotalsOnly()) return <TotalsOnlyNote id={id} title={widgetTitle(id)} />
        return (
          <Show when={(metrics()!.recentTransactions?.length ?? 0) > 0}>
            <div class={styles.card}>
              <div class={styles.cardHeader}>
                <div class={styles.cardTitle}>Recent Transactions</div>
                <a href="#transactions" class={styles.btnLink}>
                  View All →
                </a>
              </div>
              <div class={styles.transactionList}>
                <For each={metrics()!.recentTransactions.slice(0, 5)}>
                  {(tx) => (
                    <div class={styles.transactionItem}>
                      <div
                        class={styles.transactionIcon}
                        style={{ background: getIconColor(tx.type) }}
                      >
                        {getIcon(tx.type)}
                      </div>
                      <div class={styles.transactionDetails}>
                        <div class={styles.transactionName}>{tx.description}</div>
                        <div class={styles.transactionMeta}>
                          {formatDate(tx.date)} •{' '}
                          {tx.category_name ||
                            (tx.category_id ? `#${tx.category_id}` : 'No category')}
                        </div>
                      </div>
                      <div
                        class={`${styles.transactionAmount} ${tx.type === 'expense' ? styles.expense : styles.income}`}
                      >
                        {tx.type === 'expense' ? '-' : '+'}
                        {money(tx.amount)}
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </Show>
        )
      case 'upcoming-bills':
        if (activeIsTotalsOnly()) return <TotalsOnlyNote id={id} title={widgetTitle(id)} />
        return (
          <Show when={(metrics()!.upcomingBills?.length ?? 0) > 0}>
            <div class={styles.card}>
              <div class={styles.cardHeader}>
                <div class={styles.cardTitle}>Upcoming Bills</div>
                <a href="#bills" class={styles.btnLink}>
                  View All →
                </a>
              </div>
              <div class={styles.transactionList}>
                <For each={metrics()!.upcomingBills.slice(0, 5)}>
                  {(bill: any) => {
                    const brand = matchBrand(bill.name, bill.category_color)
                    const isBrand = !!brand.displayName || bill.type === 'subscription'
                    const hasCategoryIcon = !!(bill.category_icon || bill.category_color)
                    return (
                      <div class={styles.transactionItem}>
                        <div
                          class={styles.transactionIcon}
                          style={
                            isBrand
                              ? { background: brand.bgColor, color: brand.color }
                              : hasCategoryIcon
                                ? { background: bill.category_color || getIconColor('expense') }
                                : { background: getIconColor('expense') }
                          }
                        >
                          <Show
                            when={isBrand}
                            fallback={
                              hasCategoryIcon ? (
                                getCategorySvg(bill.name, 18, bill.category_icon)
                              ) : (
                                <svg
                                  fill="none"
                                  stroke="currentColor"
                                  stroke-width="2"
                                  viewBox="0 0 24 24"
                                >
                                  <path
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                                  />
                                </svg>
                              )
                            }
                          >
                            {brand.icon()}
                          </Show>
                        </div>
                        <div class={styles.transactionDetails}>
                          <div class={styles.transactionName}>{bill.name}</div>
                          <div class={styles.transactionMeta}>
                            {dueDateLabel(nextDue(bill))} • {dueInWords(daysToDue(bill))}
                          </div>
                        </div>
                        <div class={`${styles.transactionAmount} ${styles.expense}`}>
                          {money(bill.amount)}
                        </div>
                      </div>
                    )
                  }}
                </For>
              </div>
            </div>
          </Show>
        )
      case 'recurring-insights':
        if (activeIsTotalsOnly()) return <TotalsOnlyNote id={id} title={widgetTitle(id)} />
        return (
          <div class={styles.card}>
            <div class={styles.cardHeader}>
              <div class={styles.cardTitle}>Recurring Insights</div>
            </div>
            <RecurringInsightsCard />
          </div>
        )
      case 'income-vs-expenses':
        return (
          <div class={styles.card} style="margin-bottom: 16px;">
            <div class={styles.cardHeader}>
              <div class={styles.cardTitle}>Income vs Expenses</div>
            </div>
            <div class={styles.chartContainer}>
              <ChartWrapper
                type="bar"
                data={{
                  labels: ['Income', 'Expenses', 'Net'],
                  datasets: [
                    {
                      label: 'Amount',
                      data: [
                        metrics()!.totalIncome || 0,
                        metrics()!.totalExpenses || 0,
                        (metrics()!.totalIncome || 0) - (metrics()!.totalExpenses || 0),
                      ],
                      backgroundColor: [
                        theme.getChartColors().income,
                        theme.getChartColors().expense,
                        (metrics()!.totalIncome || 0) - (metrics()!.totalExpenses || 0) >= 0
                          ? theme.getChartColors().income
                          : theme.getChartColors().expense,
                      ],
                      borderRadius: 8,
                    },
                  ],
                }}
                options={{ scales: { y: { grace: '10%' } } }}
                height={250}
                showExport
                filename="income-vs-expenses"
                onElementClick={(hit) => {
                  if (hit.index === 0) setTrace(buildIncomeTrace())
                  else if (hit.index === 1) setTrace(buildExpensesTrace())
                  else setTrace(buildBalanceTrace())
                }}
              />
            </div>
          </div>
        )
      default:
        return null
    }
  }

  return (
    <div data-test-id="dashboard-container">
      <div class={styles.pageHeader} data-test-id="dashboard-header" data-tour="dashboard-header">
        {/* Row 1: title left, view actions right. Row 2: all period controls. Keeping the
            period selectors off the title row is what lets everything breathe at any width. */}
        <div class={styles.headerTopRow}>
          <div class={styles.pageTitle}>
            <PageTitle>Dashboard</PageTitle>
            <p data-test-id="dashboard-subtitle">Your financial overview</p>
          </div>
          <div class={styles.headerButtons}>
            <Show when={tags().length > 0}>
              <select
                class={styles.tagFilterSelect}
                data-test-id="dashboard-tag-filter"
                aria-label="Filter dashboard by tag"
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
            </Show>
            <button
              class={styles.btnSecondary}
              onClick={showSettings}
              data-test-id="dashboard-views"
              title="Show, hide and reorder dashboard widgets"
            >
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.964-7.178z"
                />
                <circle cx="12" cy="12" r="3" />
              </svg>
              Views
            </button>
            <button
              class={styles.btnPrimary}
              onClick={() => void refreshDashboard()}
              data-test-id="dashboard-refresh"
            >
              <svg
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/*
        Both are direct children of the page, not of a shared flex row. `position: sticky` only
        travels inside its own parent's box (see PeriodBar.module.css), so a wrapper sized to the
        bar pins it for zero pixels — which is exactly what a row holding the bar and the rail did.
      */}
      <PeriodBar tourAnchor="dashboard-period" class={styles.periodBarSlot} />
      <Show when={activeTag()}>
        {(tag) => (
          <div class={styles.tagScopeBanner} data-test-id="dashboard-tag-banner" role="status">
            <span>
              Filtered by tag <strong>#{tag().name}</strong>. Income, expenses, and charts show only
              tagged transactions; account balances stay unchanged.
            </span>
            <button
              type="button"
              class={styles.tagScopeClear}
              data-test-id="dashboard-tag-clear"
              onClick={() => setSelectedTagId(null)}
            >
              Clear filter
            </button>
          </div>
        )}
      </Show>
      <Show when={emptyMonthLine()}>
        {(line) => (
          <p class={styles.emptyMonth} data-test-id="dashboard-empty-month" role="status">
            {line()}
          </p>
        )}
      </Show>
      {/* Your next step is about setting up a profile of your own: not one shared as totals only. */}
      <Show when={!activeIsTotalsOnly()}>
        <WidgetBoundary id="next-step" title={widgetTitle('next-step')}>
          <DashboardNextStep view={guidance} profile={circlesProfile} />
        </WidgetBoundary>
      </Show>
      <Show when={isWidgetVisible('badges')}>
        <WidgetBoundary id="badges" title={widgetTitle('badges')}>
          <BadgeRail />
        </WidgetBoundary>
      </Show>

      {/* No page-wide skeleton: the widgets render at once, each with its own loading state, so a
          read that is slow or fails holds back only the widgets built from it. Every widget from
          here down sits in its own WidgetBoundary: a read that fails, or a widget that throws,
          shows a note in that widget's place and the rest still render. The metrics grid is
          hideable in Views, and shown for the tour's Summary metrics step. */}
      <Show when={isWidgetVisible('metrics') || tourOnMetrics()}>
        <WidgetBoundary
          id="metrics"
          title={widgetTitle('metrics')}
          error={metricsError()}
          onRetry={retryMetrics}
        >
          <Show when={metrics()} fallback={<SkeletonCard count={4} />}>
            <div
              class={styles.metricsGrid}
              data-test-id="dashboard-metrics"
              data-tour="dashboard-metrics"
            >
              <div
                class={`${styles.metricCard} ${styles.networth}`}
                data-test-id="dashboard-metric-networth"
                {...traceCardProps(buildNetWorthTrace)}
              >
                <div class={styles.metricLabel}>
                  Net Worth
                  <DataScopeInfo
                    text="Sum of all account balances right now (not period-filtered)"
                    metricKind="balance"
                    scope={metrics()?.dataScope}
                    profiles={selectedProfileNames()}
                    testId="dashboard-scope-networth"
                  />
                </div>
                <div class={styles.metricValue} data-test-id="dashboard-metric-networth-value">
                  {money(metrics()!.balance)}
                </div>
                <div class={styles.metricSubtext}>Total account balances</div>
                {/* eslint-disable-next-line eqeqeq */}
                {metrics()!.momBalanceDelta != null && (
                  <MonthChangeLine delta={metrics()!.momBalanceDelta!} />
                )}
                <Show when={monthlyData()}>
                  <div class={styles.metricSpark}>
                    <Sparkline
                      data={monthlyData()!.netWorth.slice(-12)}
                      color="var(--accent-warm)"
                    />
                  </div>
                </Show>
              </div>
              <div
                class={`${styles.metricCard} ${styles.income}`}
                data-test-id="dashboard-metric-income"
                {...traceCardProps(buildIncomeTrace)}
              >
                <div class={styles.metricLabel}>
                  Income
                  <DataScopeInfo
                    text={`Sum of income transactions in ${periodText()}`}
                    metricKind="income"
                    scope={metrics()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-income"
                  />
                </div>
                <div class={`${styles.metricValue} ${styles.positive}`}>
                  {money(metrics()!.totalIncome)}
                </div>
                <div class={styles.metricSubtext}>For this period</div>
                {/* eslint-disable-next-line eqeqeq */}
                {metrics()!.momIncomeDelta != null && (
                  <MonthChangeLine delta={metrics()!.momIncomeDelta!} />
                )}
                <Show when={monthlyData()}>
                  <div class={styles.metricSpark}>
                    <Sparkline data={monthlyData()!.income.slice(-12)} color="var(--income)" />
                  </div>
                </Show>
              </div>
              <div
                class={`${styles.metricCard} ${styles.expense}`}
                data-test-id="dashboard-metric-expenses"
                {...traceCardProps(buildExpensesTrace)}
              >
                <div class={styles.metricLabel}>
                  Expenses
                  <DataScopeInfo
                    text={`Sum of expense transactions in ${periodText()}`}
                    metricKind="expense"
                    scope={metrics()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-expenses"
                  />
                </div>
                <div class={`${styles.metricValue} ${styles.expense}`}>
                  {money(metrics()!.totalExpenses)}
                </div>
                <div class={styles.metricSubtext}>For this period</div>
                {/* eslint-disable-next-line eqeqeq */}
                {metrics()!.momExpenseDelta != null && (
                  <MonthChangeLine delta={metrics()!.momExpenseDelta!} />
                )}
                <Show when={monthlyData()}>
                  <div class={styles.metricSpark}>
                    <Sparkline data={monthlyData()!.expenses.slice(-12)} color="var(--expense)" />
                  </div>
                </Show>
              </div>
              <div
                class={`${styles.metricCard} ${styles.balance}`}
                data-test-id="dashboard-metric-balance"
                {...traceCardProps(buildBalanceTrace)}
              >
                <div class={styles.metricLabel}>
                  Balance
                  <DataScopeInfo
                    text={`Income − expenses in ${periodText()}`}
                    metricKind="net"
                    scope={metrics()?.dataScope}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-balance"
                  />
                </div>
                <div
                  class={`${styles.metricValue} ${metrics()!.totalIncome - metrics()!.totalExpenses >= 0 ? styles.positive : styles.expense}`}
                >
                  {money(metrics()!.totalIncome - metrics()!.totalExpenses)}
                </div>
                <div class={styles.metricSubtext}>Monthly net</div>
                <Show when={monthlyData()}>
                  <div class={styles.metricSpark}>
                    <Sparkline
                      data={monthlyData()!
                        .income.slice(-12)
                        .map((v, i) => v - monthlyData()!.expenses.slice(-12)[i])}
                      color="var(--primary)"
                    />
                  </div>
                </Show>
              </div>
            </div>
          </Show>
        </WidgetBoundary>
      </Show>

      {/* The savings rate over the last 12 months, at its own spot like the metrics: it reads
              the circles' facts, not the period above. Placed among the widgets under Show more,
              as a layout saved with the old Savings rate card has it, it is drawn there. */}
      <Show when={isWidgetVisible('savings-gauge') && !gaugeInTail(widgetOrder())}>
        <WidgetBoundary id="savings-gauge" title={widgetTitle('savings-gauge')}>
          {/* It works its months out from single transactions, which the owner keeps. */}
          <Show
            when={!activeIsTotalsOnly()}
            fallback={<TotalsOnlyNote id="savings-gauge" title={widgetTitle('savings-gauge')} />}
          >
            <SavingsGauge view={guidance()} profile={circlesProfile()} />
          </Show>
        </WidgetBoundary>
      </Show>

      {/* Direction A overview deck — the default "mission control" view.
              Panels are individually hideable via Views; the classic widgets
              and charts continue below the fold. */}
      <OverviewDeck
        visible={isWidgetVisible}
        year={year()}
        month={month()}
        periodText={periodText()}
        sankeyData={sankeyData()}
        sankeyScope={sankeyScope()}
        sankeyError={sankeyError()}
        onRetrySankey={() => {
          loadSankey(sankeyUrl)
        }}
        monthlyData={monthlyData()}
        chartsError={chartsError() ?? netWorthError()}
        metricsError={metricsError()}
        onRetryMetrics={retryMetrics}
        totalsOnly={activeIsTotalsOnly()}
        totalIncome={metrics()?.totalIncome || 0}
        totalExpenses={metrics()?.totalExpenses || 0}
        recentTransactions={metrics()?.recentTransactions || []}
        includeExcluded={includeExcluded()}
        onToggleIncludeExcluded={toggleIncludeExcluded}
        profiles={selectedProfileNames()}
        tagId={selectedTagId()}
        tagName={activeTag()?.name ?? null}
        onTraceSankeyNode={openSankeyNodeTrace}
        onTraceHeatmapCell={openHeatmapCellTrace}
        onTraceTrend={(metric) => {
          if (metric === 'networth') setTrace(buildNetWorthTrace())
          else if (metric === 'income') setTrace(buildIncomeTrace())
          else setTrace(buildExpensesTrace())
        }}
      />

      {/* Show more — reveals the classic charts + widget tail below the deck. */}
      <button
        type="button"
        class={styles.showMoreToggle}
        data-test-id="dashboard-show-more"
        onClick={toggleShowMore}
        aria-expanded={showMore()}
      >
        {showMore() ? 'Show less' : 'Show more'}
        <svg
          viewBox="0 0 16 16"
          class={styles.showMoreChevron}
          classList={{ [styles.showMoreChevronOpen]: showMore() }}
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      <Show when={showMore()}>
        {/* Charts Section */}
        <div
          class={styles.chartsGrid}
          role="region"
          aria-label="charts overview"
          data-test-id="dashboard-charts"
          data-tour="dashboard-charts"
        >
          <WidgetBoundary
            id="chart-net-worth"
            title={widgetTitle('chart-net-worth')}
            error={netWorthError()}
            onRetry={retryMetrics}
            class={styles.card}
          >
            <div class={styles.card}>
              <div class={styles.cardHeader}>
                <div class={styles.cardTitle}>Net Worth Over Time</div>
              </div>
              <div class={styles.chartContainerTall}>
                {monthlyData() ? (
                  <ChartErrorBoundary title="Net Worth chart">
                    <ChartWrapper
                      type="line"
                      data={{
                        labels: monthlyData()!.labels,
                        datasets: [
                          {
                            label: 'Net Worth',
                            data: monthlyData()!.netWorth,
                            borderColor: theme.getChartColors().primary,
                            backgroundColor: theme.getChartColors().primaryBg,
                            fill: true,
                            tension: 0.4,
                          },
                        ],
                      }}
                      height={320}
                      showExport
                      filename="net-worth-over-time"
                    />
                  </ChartErrorBoundary>
                ) : (
                  <SkeletonChart />
                )}
              </div>
            </div>
          </WidgetBoundary>
          <WidgetBoundary
            id="chart-cash-flow"
            title={widgetTitle('chart-cash-flow')}
            error={chartsError()}
            onRetry={retryMetrics}
            class={styles.card}
          >
            <div class={styles.card}>
              <div class={styles.cardHeader}>
                <div class={styles.cardTitle}>
                  Cash Flow (12 Months)
                  <DataScopeInfo
                    text="Monthly income and expenses over the last 12 months"
                    metricKind="all"
                    scope={chartsScope()}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    alwaysShow={false}
                    testId="dashboard-scope-cashflow"
                  />
                </div>
              </div>
              <div class={styles.chartContainerMedium}>
                {monthlyData() ? (
                  <ChartErrorBoundary title="Cash Flow chart">
                    <ChartWrapper
                      type="line"
                      data={{
                        labels: monthlyData()!.monthlyLabels,
                        datasets: [
                          {
                            label: 'Income',
                            data: monthlyData()!.income,
                            borderColor: theme.getChartColors().income,
                            backgroundColor: theme.getChartColors().incomeBg,
                            fill: true,
                            tension: 0.4,
                          },
                          {
                            label: 'Expenses',
                            data: monthlyData()!.expenses,
                            borderColor: theme.getChartColors().expense,
                            backgroundColor: theme.getChartColors().expenseBg,
                            fill: true,
                            tension: 0.4,
                          },
                        ],
                      }}
                      height={300}
                      showExport
                      filename="cash-flow-12months"
                      onElementClick={openCashFlowHitTrace}
                    />
                  </ChartErrorBoundary>
                ) : (
                  <SkeletonChart />
                )}
              </div>
            </div>
          </WidgetBoundary>
        </div>

        {/* Dynamic Widgets — rendered in saved order, only visible widgets shown. The ones
                with a fixed spot are placed above, so the order skips them (and Views gives
                them no drag handle). The savings gauge is drawn here only in a layout whose
                order keeps it among these (gaugeInTail). */}
        <For each={widgetOrder()}>
          {(widgetId) => (
            <Show when={isWidgetVisible(widgetId) && !hasFixedSpot(widgetId, widgetOrder())}>
              {/* Each in its own boundary: one failing shows its own note, never the page's. */}
              <WidgetBoundary
                id={widgetId}
                title={widgetTitle(widgetId)}
                error={METRICS_WIDGETS.has(widgetId) ? metricsError() : null}
                onRetry={METRICS_WIDGETS.has(widgetId) ? retryMetrics : undefined}
              >
                <Show
                  when={!METRICS_WIDGETS.has(widgetId) || metrics()}
                  fallback={<SkeletonCard count={1} />}
                >
                  {renderWidget(widgetId)}
                </Show>
              </WidgetBoundary>
            </Show>
          )}
        </For>
      </Show>

      {/* Widget Settings Modal */}
      <Show when={showSettingsModal()}>
        <div class={styles.modalOverlay} onClick={() => setShowSettingsModal(false)}>
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowSettingsModal(false) })
            }}
            class={`${styles.modal} ${styles.modalMd}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-views-heading"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <div id="dashboard-views-heading" class={styles.modalTitle}>
                Dashboard Views
              </div>
              <div class={styles.modalHeaderActions}>
                <button class={styles.headerResetBtn} onClick={() => resetViews()?.()}>
                  Reset Default
                </button>
                <button
                  class={`${styles.btnPrimary} ${styles.headerSaveBtn}`}
                  onClick={() => saveViews()?.()}
                  data-test-id="dashboard-views-save-header"
                >
                  Save &amp; Close
                </button>
                <button
                  class={styles.modalClose}
                  onClick={() => setShowSettingsModal(false)}
                  aria-label="Close"
                >
                  <svg
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                  >
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            <div class={styles.modalBody}>
              <DashboardSettings
                onSave={handleSettingsSave}
                registerReset={(fn) => setResetViews(() => fn)}
                registerSave={(fn) => setSaveViews(() => fn)}
              />
            </div>
          </div>
        </div>
      </Show>
      <WidgetBoundary id="trace" title={widgetTitle('trace')}>
        <TraceDrawer trace={activeTrace()} onClose={() => setTrace(null)} />
      </WidgetBoundary>
    </div>
  )
}

function getIcon(type: string) {
  if (type === 'income') {
    return (
      <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M7 11l5-5m0 0l5 5m-5-5v12"
        />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M17 13l-5 5m0 0l-5-5m5 5V6"
      />
    </svg>
  )
}

function getIconColor(type: string): string {
  return type === 'expense' ? 'var(--danger)' : 'var(--income)'
}
