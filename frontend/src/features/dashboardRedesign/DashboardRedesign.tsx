/**
 * Redesigned Dashboard (brand redesign).
 *
 * Overview, five focus presets, SVG charts (zero chart.js / d3 imports), Summary-driven linked
 * hero, flat card frames, real TraceDrawer integration, and responsive 12-column grid.
 */
import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
  untrack,
} from 'solid-js'
import { daysBetween } from '../../../../shared/calendarMonths'
import { UNCATEGORISED_NAME } from '../../../../shared/cashFlow'
import { monthName } from '../../../../shared/dateFormat'
import { compareText } from '../../../../shared/i18n/format'
import { language } from '../../../../shared/i18n/languages'
import { parseTagIdParam } from '../../../../shared/tagFilter'
import { getCategorySvg } from '../../components/CategoryIcon'
import { HeatGrid, RankedBars } from '../../components/charts'
import DataScopeInfo from '../../components/DataScopeInfo'
import { settleLines } from '../../components/dividerMotion'
import { readState } from '../../components/Figure'
import DashboardNextStep from '../../components/guidance/DashboardNextStep'
import OrbitalDivider from '../../components/OrbitalDivider'
import ProfileOwnerBadge, { profileNameOf, spansProfiles } from '../../components/ProfileOwnerBadge'
import TraceDrawer from '../../components/TraceDrawer'
import { TRACE } from '../../components/TraceDrawer.messages'
import { scopeFacts, shareText } from '../../components/traceFacts'
import { TotalsOnlyNote, WidgetBoundary } from '../../components/WidgetBoundary'
import { evaluationFailure } from '../../core/achievementsStore'
import { answered } from '../../core/answered'
import {
  api,
  apiHouseholdGet,
  apiPut,
  formatCurrency,
  formatDate,
  getLocalCurrency,
} from '../../core/api'
import { activeProfileId, householdProfileIds } from '../../core/apiProfileScope'
import { getProfileVersion, openScope, useAppState } from '../../core/appStore'
import { circlesProfileName } from '../../core/circlesProfile'
import {
  DEFAULT_VISIBLE,
  DEFAULT_WIDGET_ORDER,
  loadWidgetPrefs,
  saveWidgetPrefs,
  widgetsAtDefaults,
} from '../../core/dashboardWidgets'
import { asOneWrite, entityVersion } from '../../core/dataVersions'
import { isExampleProfileName } from '../../core/demoMode'
import { gettingStartedKnown, gettingStartedRecord } from '../../core/gettingStarted'
import {
  registerDashboardFocusHandler,
  setActiveDashboardFocus,
} from '../../core/globalUtilityStore'
import { useGuidance } from '../../core/guidance'
import { GUIDANCE } from '../../core/guidance.messages'
import { cardFailure, withinTime } from '../../core/loadFailure'
import { signalPageReady } from '../../core/pageTransition'
import { gatedSource, refetchOnActive, usePageActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import {
  activeIsReadOnly,
  activeIsTotalsOnly,
  isTotalsOnly,
  rowIsReadOnly,
} from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { adoptBrowserGoal } from '../../core/savingsGoal'
import { spotlightActive, spotlightStep, tourSteps } from '../../core/spotlightStore'
import { getStorageMode } from '../../core/storage/storageFactory'
import { createViewChoice } from '../../core/viewChoice'
import { WORDS } from '../../core/words.messages'
import { useLocalDay } from '../../utils/localDay'
import {
  chartWindow,
  label as periodName,
  localToday,
  monthIn,
  monthPeriod,
  periodsEqual,
  toRange,
  toYYYYMM,
} from '../../utils/period'
import { daysToDue, dueDateLabel, dueInWords, nextDue } from '../billDue'
import { createBillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import MissedPaymentPrompt from '../billsRedesign/MissedPayment'
import {
  emptyMonthNote,
  latestMonthWithEntries,
  monthChange,
  monthHasEntries,
  takeWeekOneMonth,
} from '../dashboardMonth'
import { addHomeValue } from '../netWorthHome'
import { missedBills, primeActivityBills, refreshActivityFeeds } from './activityStore'
import { DASHBOARD } from './dashboard.messages'
import { dashboardBills } from './dashboardBills'
import DashboardCard from './DashboardCard'
import {
  loadInitialFocus,
  parseFocusFromHash,
  persistFocus,
  persistTagHash,
} from './dashboardFocus'
import DashboardHeader from './DashboardHeader'
import styles from './DashboardRedesign.module.css'
import { playEntrance } from './entrance'
import MonthLine from './MonthLine'
import NetWorthAsk from './NetWorthAsk'
import { holdsMoreThanMoney, netWorthGroupsTrace, netWorthLine } from './netWorthParts'
import { OVERVIEW } from './overview.messages'
import OverviewBadgeStrip from './OverviewBadgeStrip'
import OverviewHero from './OverviewHero'
import ProgressView from './ProgressView'
import { PROGRESS_VIEW } from './progressView.messages'
import SpendingView from './SpendingView'
import SubscriptionsView from './SubscriptionsView'
import { SUMMARY } from './summary.messages'
import SummaryCard, { loadSavedSummaryMetric, saveSummaryMetric } from './SummaryCard'
import { WEALTH } from './wealth.messages'
import WealthView from './WealthView'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'
import type { HeatDay } from '../../components/charts'
import type { CalcTrace, TraceBreakdownItem } from '../../components/TraceDrawer'
import type * as Models from '../../types/models'
import type { Period } from '../../utils/period'
import type { DashboardFocus } from './dashboardFocus'
import type { SummaryMetric, UpcomingMonth } from './SummaryCard'

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

function readHashTagId(): number | null {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const route = q < 0 ? raw : raw.slice(0, q)
  if (route !== '' && route !== 'dashboard') return null
  if (q < 0) return null
  const params = new URLSearchParams(raw.slice(q + 1))
  return parseTagIdParam(params.get('tag') ?? params.get('tagId'))
}

function monthBounds(y: number, m: number): { from: string; to: string } {
  const mm = String(m).padStart(2, '0')
  const lastDay = new Date(y, m, 0).getDate()
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` }
}

/** A chart's month (YYYY-MM) as dates, kept inside the dates the chart covers. */
function monthWithin(monthIso: string, window: { from: string; to: string }) {
  const month = monthBounds(Number(monthIso.slice(0, 4)), Number(monthIso.slice(5, 7)))
  return {
    from: month.from > window.from ? month.from : window.from,
    to: month.to < window.to ? month.to : window.to,
  }
}

/** Days as a figure's drawer names them: "March 2025" when they are a whole month, one day, or from and to. */
function daysText(days: { from: string; to: string }): string {
  const year = Number(days.from.slice(0, 4))
  const month = monthBounds(year, Number(days.from.slice(5, 7)))
  if (days.from === month.from && days.to === month.to) {
    return formatDate(days.from.slice(0, 7), 'monthLong')
  }
  if (days.from === days.to) return formatDate(days.from)
  return periodName({ mode: 'range', year, from: days.from, to: days.to, preset: 'custom' })
}

/** Why a card's read failed: the error is kept, and its words are made when they are read. */
function createFailure() {
  const [failure, setFailure] = createSignal<{ error: unknown } | null>(null)
  const words = () => {
    const failed = failure()
    return failed && cardFailure(failed.error)
  }
  return [words, setFailure] as const
}

/** A category's part of the spending, as the Dashboard's answer gives it. */
interface SpentCategory {
  id: string | number
  categoryId?: number
  name: string
  amount: number
  /** The entries without a category. */
  none: boolean
}

/** The profile sets whose loan question was closed, on this device. */
const NET_WORTH_ASK_KEY = 'dashboard_net_worth_ask_closed'

function readClosedAsks(): ReadonlySet<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(NET_WORTH_ASK_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeClosedAsks(keys: ReadonlySet<string>): void {
  try {
    localStorage.setItem(NET_WORTH_ASK_KEY, JSON.stringify([...keys]))
  } catch {
    /* ignore storage failures */
  }
}

/** The figures the hero's sentence was worked out from, with the month they are for. */
interface HeroFigures {
  income: number
  expenses: number
  kept: number
  netWorth: number
  periodLabel: string
}

export default function DashboardRedesign() {
  const state = useAppState()
  const { period, setPeriod, helpers } = usePeriod()
  const guidance = useGuidance('dashboard')

  // A goal this browser kept before goals were the profile's moves to the first profile here.
  createEffect(() => {
    const view = guidance()
    if (view && !activeIsReadOnly()) void adoptBrowserGoal(view)
  })

  const [focus, setFocusSignal] = createSignal<DashboardFocus>(loadInitialFocus())
  // The Subscriptions view reads its own bills and recurring rules. Refresh, and a link that lands
  // on the view while it is already open, ask it to read them again through this count.
  const [subscriptionsReload, setSubscriptionsReload] = createSignal(0)
  const reloadSubscriptions = () => setSubscriptionsReload((n) => n + 1)
  const [summaryMetric, setSummaryMetricSignal] =
    createSignal<SummaryMetric>(loadSavedSummaryMetric())
  const [selectedTagId, setSelectedTagIdSignal] = createSignal<number | null>(readHashTagId())
  const [includeExcluded, setIncludeExcluded] = createViewChoice<boolean>(
    'dashboard.includeExcluded',
    false
  )

  const initialPrefs = loadWidgetPrefs()
  const [visibleWidgets, setVisibleWidgets] = createSignal<string[]>(initialPrefs.visible)
  const [collapsedWidgets, setCollapsedWidgets] = createSignal<string[]>(initialPrefs.collapsed)
  const keepWidgetPrefs = () => {
    saveWidgetPrefs({
      visible: visibleWidgets(),
      order: DEFAULT_WIDGET_ORDER,
      collapsed: collapsedWidgets(),
    })
  }
  const widgetsAreDefault = () => widgetsAtDefaults(visibleWidgets(), collapsedWidgets())

  const [metrics, setMetrics] = createSignal<Models.DashboardMetrics | null>(null)
  /**
   * Net worth's parts and rows (/api/dashboard/net-worth), for the lists behind the figure, with
   * the profiles they were read for: after a switch they are another view's and are not shown.
   */
  const [worthRead, setWorthRead] = createSignal<{
    for: string
    read: Models.NetWorthResponse
  } | null>(null)
  const worth = () => {
    const held = worthRead()
    return held && held.for === openScope() ? held.read : null
  }
  const setWorth = (read: Models.NetWorthResponse, scope = openScope()) => {
    setWorthRead({ for: scope, read })
  }
  const [monthlyData, setMonthlyData] = createSignal<Models.DashboardChartData | null>(null)
  // The dates the monthly bars cover (chartWindow): what a tapped bar's drawer is kept inside.
  const [chartsWindow, setChartsWindow] = createSignal<{ from: string; to: string } | null>(null)
  const [loadingMetrics, setLoadingMetrics] = createSignal(true)
  const [periodRefetching, setPeriodRefetching] = createSignal(false)
  const [loadingCharts, setLoadingCharts] = createSignal(true)
  const [metricsError, setMetricsFailure] = createFailure()
  // The monthly history (/api/dashboard/charts) and the net worth history
  // (/api/dashboard/net-worth) fail apart: each card says so when its own read failed.
  const [chartsError, setChartsFailure] = createFailure()
  const [netWorthError, setNetWorthFailure] = createFailure()
  // What the figures on screen are for: the period, profile, tag and Include excluded they were
  // read with. A refresh of those same figures that fails keeps them, under a slim notice with Try
  // again (`staleReads`): emptying the cards on every failed reconnect read as lost data. A read for
  // another period or profile that fails says so in its cards, as before: its figures would be
  // another view's.
  const [metricsFor, setMetricsFor] = createSignal<string | null>(null)
  const [chartsFor, setChartsFor] = createSignal<string | null>(null)
  /** The view the figures are read for: the period, profile, Include excluded and tag. */
  const viewScope = () =>
    JSON.stringify([period(), openScope(), includeExcluded(), selectedTagId()])
  const [staleReads, setStaleReads] = createSignal<ReadonlySet<string>>(new Set())
  const markStale = (read: string, stale: boolean) => {
    setStaleReads((now) => {
      if (now.has(read) === stale) return now
      const next = new Set(now)
      if (stale) next.add(read)
      else next.delete(read)
      return next
    })
  }
  /** What writes the open figure's panel, so that its words follow the language. */
  const [trace, setTrace] = createSignal<(() => CalcTrace) | null>(null)
  const openTrace = (make: () => CalcTrace) => setTrace(() => make)
  const today = useLocalDay(usePageActive('dashboard'))

  // The one month the Spending view shows: a carried year or range is its month that has today, or
  // its last month (monthIn), not the month it starts in.
  const shownMonth = () => {
    const m = monthIn(period())
    return { year: m.year, month: m.month ?? 0 }
  }

  const focusYm = () => {
    const [y, m] = toYYYYMM(period()).split('-').map(Number)
    return { year: y, month: m }
  }

  const selectFocus = (next: DashboardFocus) => {
    setFocusSignal(next)
    persistFocus(next)
  }

  registerDashboardFocusHandler(selectFocus)
  createEffect(() => {
    setActiveDashboardFocus(focus())
  })
  onCleanup(() => {
    registerDashboardFocusHandler(null)
  })

  const selectSummaryMetric = (next: SummaryMetric) => {
    setSummaryMetricSignal(next)
    saveSummaryMetric(next)
  }

  const selectTag = (id: number | null) => {
    setSelectedTagIdSignal(id)
    persistTagHash(id)
  }

  // The address says the tag filter the page shows, as `tag=`: an older link's `tagId=` gives way.
  const keepTagOnAddress = () => {
    const id = untrack(selectedTagId)
    if (id !== null) persistTagHash(id)
  }
  keepTagOnAddress()

  const toggleWidget = (id: string) => {
    setVisibleWidgets((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
    keepWidgetPrefs()
  }

  /** Folds or opens a card in place (Your next step); kept with the rest of the layout. */
  const setWidgetCollapsed = (id: string, collapsed: boolean) => {
    setCollapsedWidgets((prev) => {
      const rest = prev.filter((item) => item !== id)
      return collapsed ? [...rest, id] : rest
    })
    keepWidgetPrefs()
  }

  const resetWidgets = () => {
    setVisibleWidgets([...DEFAULT_VISIBLE])
    setCollapsedWidgets([])
    keepWidgetPrefs()
  }

  const isVisible = (id: string) => visibleWidgets().includes(id)

  // Keep Overview active while the guided tour points at Overview cards (Summary or Charts),
  // and temporarily reveal Summary even if the user hid it in Views (without changing saved prefs).
  const tourOnMetrics = () =>
    spotlightActive() &&
    tourSteps()[spotlightStep()]?.targetSelector === '[data-tour="dashboard-metrics"]'

  createEffect(() => {
    if (!spotlightActive()) return
    const sel = tourSteps()[spotlightStep()]?.targetSelector
    if (
      (sel === '[data-tour="dashboard-metrics"]' || sel === '[data-tour="dashboard-charts"]') &&
      focus() !== 'overview'
    ) {
      setFocusSignal('overview')
    }
  })

  const onHashChange = () => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== '' && route !== 'dashboard') {
      setTrace(null)
      return
    }
    const nextFocus = parseFocusFromHash(window.location.hash)
    // Already open, the view would not read again on its own: a newly opened one reads as it mounts.
    if (nextFocus === 'subscriptions' && focus() === 'subscriptions') reloadSubscriptions()
    if (nextFocus) setFocusSignal(nextFocus)
    const nextTag = readHashTagId()
    if (nextTag !== null) setSelectedTagIdSignal(nextTag)
    // A link that names the page alone (the menu's) gets the filter the page shows back on the
    // address, so a reload keeps it.
    keepTagOnAddress()
  }
  window.addEventListener('hashchange', onHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', onHashChange)
  })

  const [tagsResource] = createResource(
    gatedSource('dashboard', () => [state.profileVersion, entityVersion('tags')].join('|')),
    // A failed read is null, not an empty list: it says nothing about which tags exist, so the tag
    // the address asked for stays (below).
    async () => api.getTags().catch(() => null)
  )
  // Read without suspending (core/answered.ts): the tag list holds nothing up, and a tag read that
  // never answered used to keep the whole page on "Loading...".
  const tags = () => answered(tagsResource) ?? []
  const activeTag = createMemo(() => tags().find((t) => t.id === selectedTagId()) ?? null)

  createEffect(() => {
    const id = selectedTagId()
    const known = tagsResource.state === 'ready' ? tagsResource.latest : undefined
    if (id !== null && known && !known.some((t) => t.id === id)) {
      selectTag(null)
    }
  })

  const [heatmapResource, { refetch: refetchHeatmap }] = createResource(
    gatedSource('dashboard', () => ({
      // The year of the month the Spending view shows, so its pace and calendar have their days.
      year: shownMonth().year,
      pv: state.profileVersion,
      v: entityVersion('analytics'),
      inc: includeExcluded(),
      tagId: selectedTagId(),
    })),
    async ({ year, inc, tagId }) => {
      const excl = inc ? '&include_excluded=1' : ''
      const tagQ = tagId ? `&tagId=${tagId}` : ''
      const res = await withinTime(
        apiHouseholdGet<{
          dates: Record<string, number>
          dataScope?: DataScopeSummary
        }>(`/api/analytics/daily-heatmap?year=${year}&type=expense${excl}${tagQ}`)
      )
      const days: HeatDay[] = Object.entries(res.dates || {}).map(([date, amount]) => ({
        date,
        amount: amount || 0,
      }))
      return { days, dataScope: res.dataScope ?? null }
    }
  )

  // What the heatmap's figures are for, as the figures above (`metricsFor`): a failed refresh of
  // the same year, profile, tag and Include excluded keeps the days on screen.
  const heatmapScope = () =>
    JSON.stringify([shownMonth().year, openScope(), includeExcluded(), selectedTagId()])
  type HeatmapAnswer = NonNullable<ReturnType<typeof heatmapResource>>
  const heatmapKept = createMemo<{ scope: string; data: HeatmapAnswer } | null>(
    (kept) =>
      heatmapResource.state === 'ready'
        ? { scope: untrack(heatmapScope), data: heatmapResource.latest }
        : kept,
    null
  )
  // Read without suspending (core/answered.ts), so the page draws while the heatmap loads and its
  // own card says so.
  const heatmapData = () => {
    const now = answered(heatmapResource)
    if (now !== undefined) return now
    const kept = heatmapKept()
    return kept !== null && kept.scope === heatmapScope() ? kept.data : undefined
  }
  const heatmapStale = () => heatmapResource.state === 'errored' && heatmapData() !== undefined
  const heatmapError = () =>
    heatmapResource.error && !heatmapStale() ? cardFailure(heatmapResource.error) : null
  createEffect(() => {
    markStale('heatmap', heatmapStale())
  })

  /** Each refresh's number: an answer to one that a later refresh replaced is dropped. */
  let refreshes = 0
  const refreshDashboard = async () => {
    const asked = ++refreshes
    const current = () => asked === refreshes
    const p = period()
    const { year, month } = focusYm()
    const isAll = p.preset === 'all'
    let dateFrom: string | undefined
    let dateTo: string | undefined
    if (!isAll && p.mode !== 'month') {
      const range = toRange(p)
      dateFrom = range.from
      dateTo = range.to
    }

    // The view this refresh reads, to tell a refresh of the figures on screen from a read for
    // another view (metricsFor above).
    const scope = viewScope()
    const hadMetrics = metrics() !== null
    setLoadingMetrics(!hadMetrics)
    // Only another view's figures wait. The same month's stay up until the new ones are in: after an
    // entry was added they used to go blank for as long as the answer took.
    setPeriodRefetching(hadMetrics && metricsFor() !== scope)
    setLoadingCharts(monthlyData() === null)

    const metricsPromise = withinTime(
      api.getDashboard(month, year, dateFrom, dateTo, isAll, includeExcluded(), selectedTagId())
    )
      .then((value) => {
        // An older answer landing after a newer one must not put the older view back.
        if (!current()) return
        batch(() => {
          setMetrics(value)
          setMetricsFor(scope)
          setMetricsFailure(null)
          markStale('metrics', false)
          setLoadingMetrics(false)
          setPeriodRefetching(false)
        })
        if (Array.isArray(value.upcomingBills)) primeActivityBills(value.upcomingBills)
        // The bill list it reads is the Subscriptions focus's: one request for both.
        void refreshActivityFeeds({ bills: () => dashboardBills(untrack(subscriptionsReload)) })
        signalPageReady('dashboard')
      })
      .catch((error: unknown) => {
        if (!current()) return
        batch(() => {
          // The same figures, refreshed: they stay, and the notice says the refresh failed.
          const sameFigures = hadMetrics && metricsFor() === scope
          markStale('metrics', sameFigures)
          if (!sameFigures) setMetricsFailure({ error })
          setLoadingMetrics(false)
          setPeriodRefetching(false)
        })
        signalPageReady('dashboard')
      })

    // The bars show the period picked: a year's twelve months, a range, or the twelve months up to
    // the month picked. They used to be the last twelve months whatever the period.
    const window = chartWindow(p)
    const worthScope = openScope()
    const chartsPromise = Promise.allSettled([
      withinTime(api.getDashboardCharts(12, includeExcluded(), selectedTagId(), window)),
      withinTime(api.getNetWorth()),
    ]).then(([chartsRead, nwRead]) => {
      if (!current()) return
      const chartsData = chartsRead.status === 'fulfilled' ? chartsRead.value : null
      const nwData = nwRead.status === 'fulfilled' ? nwRead.value : null
      const chartsFailure =
        chartsRead.status === 'rejected' ? { error: chartsRead.reason as unknown } : null
      const nwFailure = nwRead.status === 'rejected' ? { error: nwRead.reason as unknown } : null
      // The same months refreshed, with neither read answering: the bars stay, under the notice.
      const refreshOfShown = monthlyData() !== null && chartsFor() === scope
      if (!chartsData && !nwData) {
        batch(() => {
          markStale('charts', refreshOfShown)
          if (!refreshOfShown) {
            setChartsFailure(chartsFailure)
            setNetWorthFailure(nwFailure)
          }
          setLoadingCharts(false)
        })
        return
      }
      const monthly = chartsData?.monthly ?? []
      const timeline = Array.isArray(nwData?.timeline) ? nwData.timeline : []
      batch(() => {
        setMonthlyData({
          months: monthly,
          // Written when they are read, so the axis follows the language.
          get labels() {
            return timeline.map((t) => formatDate(t.month, 'month'))
          },
          get monthlyLabels() {
            return monthly.map((m) => formatDate(m.month, 'month'))
          },
          income: monthly.map((m) => m.income || 0),
          expenses: monthly.map((m) => m.expense || 0),
          netWorth: timeline.map((t) => t.balance),
          netWorthMonths: timeline.map((t) => t.month),
        })
        setChartsWindow(window)
        setChartsFor(scope)
        markStale('charts', false)
        setChartsFailure(chartsData ? null : chartsFailure)
        setNetWorthFailure(nwData ? null : nwFailure)
        if (nwData) setWorth(nwData, worthScope)
        setLoadingCharts(false)
      })
    })

    await Promise.all([metricsPromise, chartsPromise])
  }

  /** The page's latest read, for an action here that waits for what it changed. */
  let lastRead: Promise<void> = Promise.resolve()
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
      lastRead = refreshDashboard()
    }
  )

  const keptAmount = () => (metrics()?.totalIncome ?? 0) - (metrics()?.totalExpenses ?? 0)
  const periodText = () => helpers.label(period())

  /**
   * What the hero's sentence says, from the summary read (/api/dashboard), not the chart's: the
   * two are separate reads and the chart can land first. Until the first answer there is nothing
   * to say (a bar stands in its line); a read for another month keeps the sentence as it was, its
   * month included, until the new figures are in; a failed read says what the cards say.
   */
  const heroFigures = createMemo<HeroFigures | null>((shown) => {
    const m = metrics()
    if (m === null) return null
    if (metricsFor() !== viewScope() && shown) return shown
    return {
      income: m.totalIncome ?? 0,
      expenses: m.totalExpenses ?? 0,
      kept: (m.totalIncome ?? 0) - (m.totalExpenses ?? 0),
      netWorth: m.balance ?? 0,
      periodLabel: periodText(),
    }
  }, null)
  const heroRead = () =>
    readState({
      answered: heroFigures() !== null && metricsError() === null,
      failed: metricsError() !== null,
    })

  const [emptyMonth, setEmptyMonth] = createSignal<{
    current: string
    latest: string
    shown: Period
  } | null>(null)
  createEffect(() => {
    const months = monthlyData()?.months ?? null
    const view = guidance()
    if (months === null || view === null || !gettingStartedKnown()) return
    if (gettingStartedRecord()?.hidden !== false || view.facts.firm) return
    untrack(() => {
      const current = localToday().slice(0, 7)
      const p = period()
      const chosen = p.mode !== 'month' || toYYYYMM(p) !== current
      const latest = chosen ? null : latestMonthWithEntries(months, current)
      const hasThisMonth = months.some((m) => m.month === current && monthHasEntries(m))
      if (!chosen && latest === null && !hasThisMonth) return
      if (!takeWeekOneMonth() || latest === null) return
      const shown = monthPeriod(Number(latest.slice(0, 4)), Number(latest.slice(5, 7)) - 1)
      setEmptyMonth({ current, latest, shown })
      setPeriod(shown)
    })
  })
  const emptyNote = () => {
    const jumped = emptyMonth()
    return jumped && periodsEqual(period(), jumped.shown)
      ? emptyMonthNote(jumped.current, jumped.latest)
      : null
  }

  const periodFilter = (): TransactionFilterParams => {
    const p = period()
    if (p.preset === 'all') return { period: 'all' }
    const range = toRange(p)
    return { from: range.from, to: range.to }
  }

  /** The Worker gives the entries without a category no name, and this device "Uncategorized". */
  const isNoCategory = (name: string | null | undefined) =>
    !name || (getStorageMode() === 'serverless' && name === UNCATEGORISED_NAME)

  /**
   * What was spent by category, largest first. All of it, so that the parts of Expenses add up to
   * it, and one to a name, since a category's entries are found by its name: two profiles'
   * Groceries are one.
   */
  const spentByCategory = createMemo(() => {
    const byName = new Map<string, SpentCategory>()
    for (const item of metrics()?.expenseByCategory ?? []) {
      const none = isNoCategory(item.category_name)
      const name = none ? TRACE.noCategory : item.category_name
      const amount = item.total ?? item.amount ?? 0
      const same = byName.get(name)
      if (same) {
        same.amount += amount
        same.categoryId = undefined
      } else {
        byName.set(name, {
          id: item.category_id ?? name,
          categoryId: typeof item.category_id === 'number' ? item.category_id : undefined,
          name,
          amount,
          none,
        })
      }
    }
    return [...byName.values()].sort((a, b) => b.amount - a.amount)
  })
  const expenseCategories = createMemo(() =>
    spentByCategory()
      .filter((c) => c.amount > 0)
      .slice(0, 6)
  )

  /** The spending of a period under one category, or under none. */
  const spendingOn = (
    spent: Pick<SpentCategory, 'name' | 'categoryId' | 'none'>,
    days: TransactionFilterParams
  ): TransactionFilterParams => ({
    ...days,
    type: 'expense',
    ...(spent.none
      ? { uncategorised: true }
      : spent.categoryId
        ? { categoryId: spent.categoryId }
        : { category: spent.name }),
  })
  /** What a category is called, also once the language is another one than it was read in. */
  const categoryName = (spent: Pick<SpentCategory, 'name' | 'none'>) =>
    spent.none ? TRACE.noCategory : spent.name

  const rankedCategoryItems = createMemo(() =>
    expenseCategories().map((cat) => ({
      id: cat.id,
      label: cat.name,
      amount: cat.amount,
      icon: getCategorySvg(cat.name, 16),
    }))
  )

  /** Expenses by category: every one there is, each with its share of the total. */
  const expenseBreakdown = (
    total: number,
    spent: readonly SpentCategory[],
    days: TransactionFilterParams
  ): TraceBreakdownItem[] =>
    spent
      .filter((cat) => Math.abs(cat.amount) >= 0.005)
      .map((cat) => ({
        label: categoryName(cat),
        value: money(cat.amount),
        ...(total > 0 ? { share: shareText(cat.amount, total) } : {}),
        filter: spendingOn(cat, days),
      }))

  /** The picked profiles shared with the person as Totals only: their accounts are not listed. */
  const totalsOnlyPicked = () =>
    householdProfileIds()
      .map((id) => state.profiles.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined && isTotalsOnly(p))
  /**
   * Net worth's panel for a figure that is money alone: each account and its balance today,
   * largest first, once they load. A profile shared as Totals only is in the total but lists no
   * account, so its part is one row (`hidden` names them), and the rows add up to the total.
   * `failed`: the accounts could not be read.
   */
  const netWorthTrace = (
    total: number,
    accounts: readonly Models.Account[] | null,
    hidden: readonly string[],
    failed = false
  ): CalcTrace => {
    const several = spansProfiles(accounts ?? [])
    const rows: TraceBreakdownItem[] = (accounts ?? [])
      .slice()
      .sort((a, b) => (b.balance || 0) - (a.balance || 0))
      .map((a) => ({
        label: several
          ? `${a.name} · ${profileNameOf(a.profile_id) ?? ''}`.replace(/ · $/, '')
          : a.name,
        value: money(a.balance || 0),
        filter: { period: 'all', accountId: a.id },
      }))
    if (accounts !== null && hidden.length > 0) {
      const listed = accounts.reduce((sum, a) => sum + (a.balance || 0), 0)
      rows.push({
        label: WEALTH.totalsOnly({ profiles: hidden.join(', ') }),
        value: money(Math.round((total - listed) * 100) / 100),
      })
    }
    return {
      title: WEALTH.netWorth,
      ofAccounts: true,
      days: TRACE.today,
      total: money(total),
      breakdown: rows,
      ...(failed
        ? { note: TRACE.accountsNotLoaded }
        : accounts === null
          ? { note: TRACE.accountsLoading }
          : {}),
    }
  }

  /**
   * Net worth's panel from its parts (/api/dashboard/net-worth): money, property and loans, each
   * listed with its sum, when the figure holds more than money or leaves a loan out. Otherwise the
   * accounts, as before.
   */
  const netWorthPanel = (
    total: number,
    read: Models.NetWorthResponse,
    hidden: readonly string[]
  ): CalcTrace => {
    const parts = {
      money: read.money ?? total,
      property: read.property ?? 0,
      loans: read.loans ?? 0,
      leftOut: read.leftOut ?? 0,
      unanswered: [],
    }
    const accounts = (read.accounts ?? []) as Models.Account[]
    const several = spansProfiles(accounts)
    const hasProperty = (read.propertyLines ?? []).length > 0
    if (!holdsMoreThanMoney(parts) && parts.leftOut <= 0 && !hasProperty) {
      return netWorthTrace(total, accounts, hidden)
    }
    return netWorthGroupsTrace({
      total,
      worth: read,
      nameOf: (row) =>
        several && row.profile_id
          ? `${row.name} · ${profileNameOf(row.profile_id) ?? ''}`.replace(/ · $/, '')
          : row.name,
      totalsOnlyNames: hidden,
      // Add account opens in the active profile: a home only for a loan of it, one they may change.
      mayAddHomeFor: (line) =>
        (line.profile_id ?? activeProfileId()) === activeProfileId() &&
        !rowIsReadOnly(line.profile_id),
    })
  }

  /**
   * "Count your loans in net worth?", asked once for the loans saved before loans counted. Close
   * leaves them out and the question folds away for these profiles; the line under the figure
   * asks again. Never on an example profile: a visitor there has nothing to decide.
   */
  const askKey = () => `${NET_WORTH_ASK_KEY}:${householdProfileIds().join(',')}`
  const [askClosedFor, setAskClosedFor] = createSignal<ReadonlySet<string>>(readClosedAsks())
  const [askAgain, setAskAgain] = createSignal(false)
  const [askBusy, setAskBusy] = createSignal(false)
  const [askError, setAskFailure] = createFailure()
  // Only the loans this person may change: each is answered in its own profile.
  const askLoans = () =>
    (metrics()?.netWorth?.unanswered ?? []).filter((loan) => !rowIsReadOnly(loan.profile_id))
  const onExample = () => isExampleProfileName(state.currentProfile?.name)
  const showAsk = () =>
    askLoans().length > 0 && !onExample() && (askAgain() || !askClosedFor().has(askKey()))
  const closeAsk = () => {
    const closed = new Set(askClosedFor())
    closed.add(askKey())
    setAskClosedFor(closed)
    writeClosedAsks(closed)
    setAskAgain(false)
    setAskFailure(null)
  }
  const countLoans = async () => {
    setAskBusy(true)
    setAskFailure(null)
    try {
      // However many loans, the pages that show net worth read it again once, this one too.
      await asOneWrite(async () => {
        for (const loan of askLoans()) {
          await apiPut(`/api/loans/${loan.id}`, { in_net_worth: 1 }, { profileId: loan.profile_id })
        }
      })
      setAskAgain(false)
    } catch (error) {
      // What was counted shows in the figure, and the card stays on the loans still open.
      setAskFailure({ error })
      setAskAgain(true)
    }
    await lastRead
    setAskBusy(false)
  }
  const netWorthLineShown = () => {
    const line = netWorthLine(metrics()?.netWorth)
    // A press asks again only where the question can be asked: a loan this person may answer.
    return line && line.asks && (onExample() || askLoans().length === 0)
      ? { ...line, asks: false }
      : line
  }

  const openSummaryTrace = (metric: SummaryMetric) => {
    const m = metrics()
    if (!m) return
    const pf = periodFilter()
    if (metric === 'networth') {
      // The accounts it sums, or its money, property and loans, each with what it holds or owes.
      // It listed the largest transactions of all time, which for most people were five salaries.
      // Only what was read for these profiles: after a switch the last read is another view's.
      const shown = worth()
      const scope = openScope()
      // As picked now: the panel is written again for another language, maybe beside other profiles.
      const hidden = totalsOnlyPicked().map((p) => p.name)
      const opened = () =>
        shown ? netWorthPanel(m.balance, shown, hidden) : netWorthTrace(m.balance, null, hidden)
      openTrace(opened)
      // The answer is for the drawer it was asked for: not once it is shut, or another one is open.
      const stillOpen = () => trace() === opened
      void withinTime(api.getNetWorth())
        .then((read) => {
          if (scope !== openScope()) return
          setWorth(read, scope)
          if (stillOpen()) openTrace(() => netWorthPanel(m.balance, read, hidden))
        })
        .catch(() => {
          if (stillOpen() && !shown) openTrace(() => netWorthTrace(m.balance, null, hidden, true))
        })
      return
    }
    // Another period is being read: the row is a bar still, and these figures are the last one's.
    if (periodRefetching()) return
    const shownPeriod = period()
    if (metric === 'income') {
      openTrace(() => ({
        title: TRACE.income,
        days: helpers.label(shownPeriod),
        total: money(m.totalIncome),
        filter: { ...pf, type: 'income' },
      }))
      return
    }
    if (metric === 'expenses') {
      const spent = spentByCategory()
      openTrace(() => ({
        title: TRACE.expenses,
        days: helpers.label(shownPeriod),
        total: money(m.totalExpenses),
        breakdown: expenseBreakdown(m.totalExpenses, spent, pf),
        filter: { ...pf, type: 'expense' },
      }))
      return
    }
    const kept = keptAmount()
    openTrace(() => ({
      title: TRACE.kept,
      days: helpers.label(shownPeriod),
      total: money(kept),
      breakdown: [
        {
          label: TRACE.income,
          value: money(m.totalIncome),
          filter: { ...pf, type: 'income' },
        },
        {
          label: TRACE.expenses,
          value: money(-m.totalExpenses),
          filter: { ...pf, type: 'expense' },
        },
      ],
      filter: pf,
    }))
  }

  const openMonthTrace = (
    metric: SummaryMetric,
    label: string,
    value: number,
    monthIso?: string
  ) => {
    if (metric === 'networth') {
      openNetWorthMonth(label, value, monthIso)
      return
    }
    // The bar's month, inside the dates the chart covers: a range's first and last bars are only
    // the days of the range in them, as their values are.
    const window = chartsWindow() ?? chartWindow(period())
    const month = monthIso && /^\d{4}-\d{2}/.test(monthIso) ? monthIso : null
    const bounds = month ? monthWithin(month, window) : window
    openTrace(() => ({
      title:
        metric === 'income' ? TRACE.income : metric === 'expenses' ? TRACE.expenses : TRACE.kept,
      days: month ? daysText(bounds) : label,
      total: money(value),
      filter: {
        ...bounds,
        ...(metric === 'income'
          ? { type: 'income' as const }
          : metric === 'expenses'
            ? { type: 'expense' as const }
            : {}),
      },
    }))
  }

  /**
   * A point on a net worth line: the balance at the end of that month (today, while it runs), and
   * the entries that moved it in the month. A tap on a past month used to open today's balance.
   */
  const openNetWorthMonth = (label: string, value: number, monthIso?: string) => {
    if (!monthIso || !/^\d{4}-\d{2}/.test(monthIso)) {
      openSummaryTrace('networth')
      return
    }
    const month = monthBounds(Number(monthIso.slice(0, 4)), Number(monthIso.slice(5, 7)))
    openTrace(() => ({
      title: WEALTH.netWorth,
      ofAccounts: true,
      days: daysText(month) || label,
      total: money(value),
      made: month.to > localToday() ? TRACE.today : TRACE.monthEnd,
      entriesTitle: TRACE.largestThatMonth,
      filter: month,
    }))
  }

  /** The net worth line's point at `index` (the last twelve months of the timeline). */
  const netWorthPointMonth = (index: number) => monthlyData()?.netWorthMonths?.slice(-12)[index]

  const openCategoryTrace = (item: { label: string; amount: number }) => {
    // As above: the amount would stand under the name of a period it is not of.
    if (periodRefetching()) return
    const total = metrics()?.totalExpenses ?? 0
    const shownPeriod = period()
    const spent = spentByCategory().find((c) => c.name === item.label) ?? {
      name: item.label,
      none: false,
    }
    const filter = spendingOn(spent, periodFilter())
    openTrace(() => ({
      title: categoryName(spent),
      days: helpers.label(shownPeriod),
      total: money(item.amount),
      facts:
        total > 0
          ? [{ label: TRACE.shareOfSpending, value: shareText(item.amount, total) }]
          : undefined,
      filter,
    }))
  }

  const openDayTrace = (day: HeatDay) => {
    openTrace(() => ({
      title: TRACE.expenses,
      days: formatDate(day.date),
      total: money(day.amount),
      filter: { from: day.date, to: day.date, type: 'expense' },
    }))
  }

  const activeTrace = createMemo<CalcTrace | null>(() => {
    const make = trace()
    if (!make) return null
    // Written again in another language, and for nothing else: the drawer keeps what it opened with.
    language()
    const raw = untrack(make)
    if (raw.ofAccounts) return raw
    const tag = activeTag()
    const shouldExclude = !includeExcluded()
    // The selection lives in localStorage, which nothing tracks: Settings and the sidebar bump the
    // profile version when they change it, so an open drawer nets transfers from that moment, not
    // only once the Dashboard's reload for the new selection lands.
    void getProfileVersion()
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
      facts: [...(raw.facts ?? []), ...scopeFacts(raw.filter, tag?.name, metrics()?.dataScope)],
      filter: attachScope(raw.filter),
      breakdown: raw.breakdown?.map((item) => ({
        ...item,
        filter: attachScope(item.filter),
      })),
    }
  })

  // Every bill, for the month line's marks on the days they fall due. A profile shared as Totals
  // only lists no single bills, so the line asks for none.
  const [lineBills] = createResource(
    () => (activeIsTotalsOnly() ? false : { round: subscriptionsReload() }),
    ({ round }) => dashboardBills(round).catch(() => [] as Models.Bill[])
  )
  // The cards rise once, as they first appear, and never when the figures come in. The section
  // lines draw once the figures are in, or could not be read, and nothing on the page moves any more.
  // An app opened at another page draws the Dashboard first and leaves it in the same moment: that
  // page's cards stand still, and these rise when the person comes here.
  const onDashboard = usePageActive('dashboard')
  let entered = false
  createEffect(() => {
    if (entered || !onDashboard()) return
    requestAnimationFrame(() => {
      if (entered || !untrack(onDashboard)) return
      entered = true
      playEntrance()
    })
  })
  const pageReady = createMemo(() => !loadingMetrics() && !loadingCharts())
  createEffect(() => {
    if (pageReady()) requestAnimationFrame(() => requestAnimationFrame(settleLines))
  })
  const upcomingBills = createMemo(() => {
    const list = metrics()?.upcomingBills ?? []
    return [...list].sort((a, b) => daysToDue(a) - daysToDue(b)).slice(0, 5)
  })
  // The payments that haven't shown up (shared/billMissed.ts), on top of the card: "Needs you".
  const needsYou = createMemo(() => missedBills())

  // An Upcoming row opens its bill in the Bills page's editor, as a Bills row's Edit does: not on
  // a profile the person may not change, and not for a row the editor cannot take (no numeric id,
  // or a type other than bill or subscription). billEditorLauncher.tsx holds those rules. With
  // several profiles selected the card lists each one's bills: a row says whose it is, opens by
  // that profile's share, and its save goes to that profile.
  const billEditor = createBillEditorLauncher()
  const upcomingSpansProfiles = createMemo(() => spansProfiles(upcomingBills()))
  const opensBill = billEditor.opensBill
  const openBill = billEditor.openBill

  const recentEntries = createMemo(() => (metrics()?.recentTransactions ?? []).slice(0, 6))

  const selectedProfileNames = () => state.profiles.map((p) => p.name)
  // The selection lives in localStorage, which nothing tracks: Settings and the sidebar bump the
  // profile version when they change it, so the name follows while the Dashboard stays mounted.
  const circlesProfile = () => {
    void getProfileVersion()
    return circlesProfileName(state.currentProfile?.id ?? 0, householdProfileIds(), state.profiles)
  }
  const toggleIncludeExcluded = () => setIncludeExcluded((v) => !v)

  const buildDelta = (delta: number | null | undefined, flow: boolean) => {
    if (delta === undefined || delta === null || period().mode !== 'month') return null
    // Income and expenses name the days they were compared with; net worth, a balance, the month
    // whose end it moved from.
    const compared = flow ? metrics()?.comparedWith : null
    return monthChange(delta, toYYYYMM(period()), getLocalCurrency(), compared)
  }
  const netWorthDelta = () => buildDelta(metrics()?.momBalanceDelta, false)
  const incomeDelta = () => buildDelta(metrics()?.momIncomeDelta, true)
  const expenseDelta = () => buildDelta(metrics()?.momExpenseDelta, true)

  // A month that has not started (January picked in December): no figures to show yet, so the
  // Summary says when it starts, with the bills due in it and its budget, and the hero says the
  // same in place of "You kept".
  const monthNotStarted = createMemo(() => {
    const p = period()
    return p.mode === 'month' && toRange(p).from > localToday()
  })
  const monthNameOf = (p: Period) => monthName((p.month ?? 0) + 1, 'long')
  const startsLine = () => {
    const from = toRange(period()).from
    const days = daysBetween(localToday(), from)
    const name = monthName(from, 'long')
    return days === 1
      ? SUMMARY.startsTomorrow({ month: name })
      : SUMMARY.startsIn(days, { month: name })
  }
  // Each read stands alone: a failed one says so with Retry, a slow one shows a placeholder, and
  // neither is ever read as zero bills or no budget.
  const [upcomingRes, { refetch: refetchUpcoming }] = createResource(
    () =>
      monthNotStarted()
        ? {
            year: period().year,
            month: (period().month ?? 0) + 1,
            pv: state.profileVersion,
            v: `${entityVersion('bills')}|${entityVersion('budgets')}`,
          }
        : null,
    async ({ year, month }) => {
      const [calendar, budgets] = await Promise.allSettled([
        apiHouseholdGet<{
          days?: Record<string, { id: number; name: string; date: string; amount: number }[]>
          summary?: { totalAmount?: number }
        }>(`/api/bills/calendar?year=${year}&month=${month}`),
        apiHouseholdGet<{ amount: number; effective_budget?: number }[]>(
          `/api/budgets/summary?year=${year}&month=${month}`
        ),
      ])
      const bills: UpcomingMonth['bills'] =
        calendar.status === 'fulfilled' && calendar.value && typeof calendar.value === 'object'
          ? {
              status: 'ready',
              list: Object.values(calendar.value.days ?? {})
                .flat()
                .sort((x, y) => x.date.localeCompare(y.date) || compareText(x.name, y.name)),
              total: calendar.value.summary?.totalAmount ?? 0,
            }
          : { status: 'error' }
      const budget: UpcomingMonth['budget'] =
        budgets.status === 'fulfilled' && Array.isArray(budgets.value)
          ? {
              status: 'ready',
              amount:
                budgets.value.length > 0
                  ? budgets.value.reduce(
                      (sum, row) => sum + (row.effective_budget ?? row.amount ?? 0),
                      0
                    )
                  : null,
            }
          : { status: 'error' }
      return { bills, budget }
    }
  )
  /**
   * The month that has not started, while it holds no entries. One with entries dated ahead keeps
   * the ordinary rows (with no change lines: nothing to compare yet), so the Summary never hides
   * what the hero draws.
   */
  const futureAndEmpty = createMemo(() => {
    if (!monthNotStarted()) return false
    const m = metrics()
    if (!m || loadingMetrics()) return false
    return m.totalIncome === 0 && m.totalExpenses === 0 && (m.recentTransactions?.length ?? 0) === 0
  })
  const upcoming = (): UpcomingMonth | null => {
    if (!futureAndEmpty()) return null
    const loaded = upcomingRes.loading ? undefined : upcomingRes.latest
    return {
      starts: startsLine(),
      bills: loaded?.bills ?? { status: 'loading' },
      budget: loaded?.budget ?? { status: 'loading' },
      onRetry: () => void refetchUpcoming(),
    }
  }

  const summaryEmpty = () => {
    const m = metrics()
    if (!m || loadingMetrics()) return false
    if (monthlyData()?.months?.some(monthHasEntries)) return false
    return (
      m.totalIncome === 0 &&
      m.totalExpenses === 0 &&
      m.balance === 0 &&
      (m.recentTransactions?.length ?? 0) === 0
    )
  }

  const renderOverview = () => (
    <>
      <MonthLine
        year={shownMonth().year}
        month={shownMonth().month}
        today={today()}
        bills={answered(lineBills) ?? []}
        ready={pageReady()}
      />
      <Show when={!activeIsTotalsOnly()}>
        <WidgetBoundary id="next-step" title={GUIDANCE.nextStep}>
          <div class={styles.nextStepWrap}>
            <DashboardNextStep
              view={guidance}
              profile={circlesProfile}
              hidden={() => !isVisible('next-step')}
              collapsed={() => collapsedWidgets().includes('next-step')}
              onCollapsedChange={(collapsed) => {
                setWidgetCollapsed('next-step', collapsed)
              }}
              failed={() => evaluationFailure() !== null}
            />
          </div>
        </WidgetBoundary>
      </Show>

      <Show when={showAsk()}>
        <NetWorthAsk
          loans={askLoans()}
          busy={askBusy()}
          error={askError()}
          onCount={() => void countLoans()}
          onAddHome={() => {
            addHomeValue(askLoans())
          }}
          onClose={closeAsk}
          class={styles.netWorthAsk}
        />
      </Show>

      <div class={styles.grid}>
        <OverviewHero
          metric={summaryMetric()}
          periodLabel={heroFigures()?.periodLabel ?? periodText()}
          selectedMonthIso={period().mode === 'month' ? toYYYYMM(period()) : undefined}
          income={heroFigures()?.income ?? 0}
          expenses={heroFigures()?.expenses ?? 0}
          kept={heroFigures()?.kept ?? 0}
          netWorth={heroFigures()?.netWorth ?? 0}
          monthlyData={monthlyData()}
          loading={loadingCharts()}
          figures={heroRead()}
          figuresError={metricsError()}
          error={summaryMetric() === 'networth' ? netWorthError() : chartsError()}
          onRetry={() => void refreshDashboard()}
          onMonthTrace={openMonthTrace}
          notStarted={
            futureAndEmpty() ? OVERVIEW.noEntries({ period: monthNameOf(period()) }) : undefined
          }
          class={`${styles.span8} ${styles.heroLeft} ${styles.heroCard}`}
        />

        <Show when={isVisible('metrics') || tourOnMetrics()}>
          <SummaryCard
            selected={summaryMetric()}
            onSelect={selectSummaryMetric}
            onTrace={openSummaryTrace}
            periodLabel={periodText()}
            netWorth={metrics()?.balance ?? 0}
            income={metrics()?.totalIncome ?? 0}
            expenses={metrics()?.totalExpenses ?? 0}
            kept={keptAmount()}
            netWorthDelta={netWorthDelta()}
            netWorthLine={netWorthLineShown()}
            onNetWorthLine={() => {
              setAskAgain(true)
            }}
            netWorthScope={
              holdsMoreThanMoney(metrics()?.netWorth) ? SUMMARY.moneyAndProperty : undefined
            }
            incomeDelta={incomeDelta()}
            expenseDelta={expenseDelta()}
            scope={metrics()?.dataScope ?? null}
            profiles={selectedProfileNames()}
            tagName={activeTag()?.name ?? null}
            onToggleIncludeExcluded={toggleIncludeExcluded}
            loading={loadingMetrics()}
            waitingPeriod={periodRefetching()}
            error={metricsError()}
            empty={summaryEmpty() && !futureAndEmpty()}
            upcoming={upcoming()}
            onRetry={() => void refreshDashboard()}
            class={`${styles.span4} ${styles.heroRight} ${styles.heroCard} ${styles.phoneFirst}`}
          />
        </Show>

        <OrbitalDivider
          label={DASHBOARD.spending}
          class={styles.span12}
          testId="dashboard-divider-spending"
        />
        <div
          class={`${styles.span12} ${styles.grid}`}
          data-test-id="dashboard-overview-deck"
          data-tour="overview-deck"
        >
          <DashboardCard
            title={OVERVIEW.whereItWent}
            sentence={
              expenseCategories().length > 0
                ? OVERVIEW.madeUp(expenseCategories().length, {
                    amount: money(expenseCategories().reduce((s, c) => s + c.amount, 0)),
                    period: periodText(),
                  })
                : undefined
            }
            loading={loadingMetrics()}
            error={metricsError()}
            onRetry={() => void refreshDashboard()}
            empty={!loadingMetrics() && rankedCategoryItems().length === 0}
            emptyMessage={OVERVIEW.noCategorised({ period: periodText() })}
            class={`${styles.span4} ${styles.tabletHalf}`}
          >
            <RankedBars
              sentence={OVERVIEW.byCategory({ period: periodText() })}
              items={rankedCategoryItems()}
              testId="dashboard-where-it-went"
              onItemTrace={openCategoryTrace}
            />
          </DashboardCard>

          <Show when={isVisible('upcoming-bills')}>
            <DashboardCard
              title={OVERVIEW.upcoming}
              loading={loadingMetrics()}
              error={metricsError()}
              onRetry={() => void refreshDashboard()}
              empty={
                !loadingMetrics() &&
                !activeIsTotalsOnly() &&
                upcomingBills().length === 0 &&
                needsYou().length === 0
              }
              emptyMessage={OVERVIEW.noUpcoming}
              class={`${styles.span4} ${styles.tabletHalf}`}
            >
              <Show
                when={!activeIsTotalsOnly()}
                fallback={<TotalsOnlyNote id="upcoming-bills" title={OVERVIEW.upcoming} />}
              >
                <div class={styles.listRows}>
                  <For each={needsYou()}>
                    {(bill) => (
                      <div
                        class={`${styles.listRow} ${styles.needsYouRow}`}
                        data-test-id="dashboard-needs-you-row"
                      >
                        <div class={styles.needsYouHead}>
                          <span class={styles.needsYouLabel}>{OVERVIEW.needsYou}</span>
                          <span class={styles.rowPrimary}>{bill.name}</span>
                          <span class={styles.rowAmount}>{money(bill.amount)}</span>
                        </div>
                        <MissedPaymentPrompt
                          bill={bill}
                          onChanged={() => {
                            void refreshActivityFeeds()
                            void refreshDashboard()
                          }}
                        />
                      </div>
                    )}
                  </For>
                  <For each={upcomingBills()}>
                    {(bill, idx) => {
                      const days = () => daysToDue(bill)
                      const isSoonestUrgent = () => idx() === 0 && days() >= 0 && days() <= 3
                      return (
                        <div
                          class={`${styles.listRow} ${styles.upcomingRow}`}
                          classList={{ [styles.upcomingRowOpens]: opensBill(bill) }}
                          data-test-id="dashboard-upcoming-row"
                          onClick={() => {
                            openBill(bill)
                          }}
                        >
                          <div style={{ 'min-width': 0 }}>
                            <Show
                              when={opensBill(bill)}
                              fallback={<div class={styles.rowPrimary}>{bill.name}</div>}
                            >
                              <button
                                type="button"
                                class={`${styles.rowPrimary} ${styles.upcomingOpenBtn}`}
                                data-test-id="dashboard-upcoming-open"
                                aria-haspopup="dialog"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openBill(bill)
                                }}
                              >
                                {bill.name}
                              </button>
                            </Show>
                            <div class={styles.rowMeta}>
                              <Show when={upcomingSpansProfiles()}>
                                <ProfileOwnerBadge
                                  profileId={bill.profile_id}
                                  name={bill.profile_name}
                                  class={styles.upcomingOwner}
                                />{' '}
                              </Show>
                              {dueDateLabel(nextDue(bill))}{' '}
                              {/* The soonest one's own dot stands where the others have a middle dot. */}
                              <Show when={isSoonestUrgent()} fallback={<>· {dueInWords(days())}</>}>
                                <span class={styles.warmUrgent} data-warm-touch="true">
                                  <span class={styles.warmDot} aria-hidden="true" />
                                  {dueInWords(days())}
                                </span>
                              </Show>
                            </div>
                          </div>
                          <span class={styles.rowAmount}>{money(bill.amount)}</span>
                          <Show when={opensBill(bill)}>
                            <span class={styles.upcomingChev} aria-hidden="true">
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                              >
                                <path d="M9 6l6 6-6 6" />
                              </svg>
                            </span>
                          </Show>
                        </div>
                      )
                    }}
                  </For>
                </div>
              </Show>
            </DashboardCard>
          </Show>

          <DashboardCard
            title={OVERVIEW.recent}
            loading={loadingMetrics()}
            error={metricsError()}
            onRetry={() => void refreshDashboard()}
            empty={!loadingMetrics() && !activeIsTotalsOnly() && recentEntries().length === 0}
            emptyMessage={
              activeIsReadOnly()
                ? OVERVIEW.noEntries({ period: periodText() })
                : OVERVIEW.noEntriesAdd({ period: periodText() })
            }
            testId="dashboard-transactions"
            class={`${styles.span4} ${styles.tabletFull}`}
          >
            <Show
              when={!activeIsTotalsOnly()}
              fallback={<TotalsOnlyNote id="recent-transactions" title={OVERVIEW.recent} />}
            >
              <div class={styles.listRows}>
                <For each={recentEntries()}>
                  {(tx) => (
                    <div class={styles.listRow} data-test-id="dashboard-transaction-item">
                      <div style={{ 'min-width': 0 }}>
                        <div class={styles.rowPrimary}>
                          {tx.description || tx.category_name || OVERVIEW.entry}
                        </div>
                        <div class={styles.rowMeta}>
                          {tx.category_name ? `${tx.category_name} · ` : ''}
                          {formatDate(tx.date)}
                        </div>
                      </div>
                      <span
                        class={styles.rowAmount}
                        classList={{
                          [styles.metricIncome]: tx.type === 'income',
                          [styles.metricExpense]: tx.type === 'expense',
                        }}
                      >
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}
                        {money(Math.abs(tx.amount))}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </DashboardCard>
        </div>

        <Show when={isVisible('deck-heatmap')}>
          <OrbitalDivider
            label={DASHBOARD.yourYear}
            class={`${styles.span12} ${styles.desktopOnly}`}
            testId="dashboard-divider-year"
          />
          <DashboardCard
            title={OVERVIEW.byDay({ year: String(shownMonth().year) })}
            loading={heatmapResource.loading && !heatmapData()}
            loadingVariant="plot"
            minBodyHeight={144}
            error={heatmapError()}
            onRetry={() => void refetchHeatmap()}
            titleInfo={
              <DataScopeInfo
                overhang
                text={OVERVIEW.daily({ year: String(shownMonth().year) })}
                metricKind="expense"
                scope={heatmapData()?.dataScope ?? null}
                profiles={selectedProfileNames()}
                tagName={activeTag()?.name ?? null}
                onToggleIncludeExcluded={toggleIncludeExcluded}
                testId="dashboard-scope-heatmap"
              />
            }
            testId="dashboard-year-grid"
            class={`${styles.span12} ${styles.desktopOnly}`}
          >
            <HeatGrid
              mode="year"
              year={shownMonth().year}
              days={heatmapData()?.days ?? []}
              sentence={OVERVIEW.dailyChart({ year: String(shownMonth().year) })}
              testId="dashboard-year-heatgrid"
              onDaySelect={openDayTrace}
            />
          </DashboardCard>
        </Show>

        <Show when={isVisible('badges') && !activeIsTotalsOnly()}>
          <OrbitalDivider
            label={DASHBOARD.progress}
            class={styles.span12}
            testId="dashboard-divider-progress"
          />
          <WidgetBoundary id="badges" title={PROGRESS_VIEW.strip} class={styles.span12}>
            <OverviewBadgeStrip
              class={styles.span12}
              onOpenProgress={() => {
                selectFocus('progress')
              }}
            />
          </WidgetBoundary>
        </Show>
      </div>
    </>
  )

  const renderSpending = () => (
    <SpendingView
      period={period()}
      periodLabel={periodText()}
      year={shownMonth().year}
      month={shownMonth().month + 1}
      includeExcluded={includeExcluded()}
      tagId={selectedTagId()}
      metrics={metrics()}
      yearHeatmapDays={heatmapData()?.days ?? []}
      loadingMetrics={loadingMetrics()}
      metricsError={metricsError()}
      onRetryMetrics={() => void refreshDashboard()}
      heatmapError={heatmapError()}
      heatmapLoading={heatmapError() === null && heatmapData() === undefined}
      onRetryHeatmap={() => void refetchHeatmap()}
      onCategoryTrace={openCategoryTrace}
      onDayTrace={openDayTrace}
    />
  )

  const renderSubscriptions = () => <SubscriptionsView reload={subscriptionsReload()} />

  const renderWealth = () => (
    <WealthView
      periodLabel={periodText()}
      netWorth={metrics()?.balance ?? 0}
      netWorthDelta={netWorthDelta()}
      netWorthParts={metrics()?.netWorth}
      peopleLoans={metrics()?.peopleLoans}
      figures={readState({ answered: metrics() !== null, failed: metricsError() !== null })}
      monthlyData={monthlyData()}
      loadingCharts={loadingCharts()}
      chartsError={netWorthError()}
      onRetryCharts={() => void refreshDashboard()}
      onTraceNetWorth={(point) => {
        if (point) openNetWorthMonth(point.label, point.value, netWorthPointMonth(point.index))
        else openSummaryTrace('networth')
      }}
      guidance={guidance()}
      profile={circlesProfile()}
    />
  )

  const renderProgress = () => (
    <Show
      when={!activeIsTotalsOnly()}
      fallback={<TotalsOnlyNote id="progress" title={DASHBOARD.progress} />}
    >
      <ProgressView guidance={guidance} profile={circlesProfile} />
    </Show>
  )

  return (
    <div class={styles.page} data-test-id="dashboard-container">
      <DashboardHeader
        focus={focus()}
        onSelectFocus={selectFocus}
        tags={tags()}
        selectedTagId={selectedTagId()}
        onSelectTag={selectTag}
        onRefresh={() => {
          reloadSubscriptions()
          void refreshDashboard()
        }}
        visibleWidgets={visibleWidgets()}
        onToggleWidget={toggleWidget}
        onResetWidgets={resetWidgets}
        widgetsAtDefaults={widgetsAreDefault()}
        billEditor={billEditor}
      />

      <Show when={activeTag()}>
        {(tag) => (
          <div
            class={styles.banner}
            data-test-id="dashboard-tag-banner"
            data-filters-view={focus() === 'subscriptions' ? 'false' : 'true'}
          >
            {/* Bills and recurring rules carry no tags, so the Subscriptions view lists them all. */}
            <Show
              when={focus() === 'subscriptions'}
              fallback={
                <span>
                  {withSlots(OVERVIEW.byTag(slots('tag')), {
                    tag: () => <span class={styles.bannerStrong}>{tag().name}</span>,
                  })}
                </span>
              }
            >
              <span>
                {withSlots(OVERVIEW.tagNotHere(slots('tag')), {
                  tag: () => <span class={styles.bannerStrong}>{tag().name}</span>,
                })}
              </span>
            </Show>
            <button
              type="button"
              class={styles.bannerBtn}
              data-test-id="dashboard-tag-clear"
              onClick={() => {
                selectTag(null)
              }}
            >
              {OVERVIEW.clearTag}
            </button>
          </div>
        )}
      </Show>

      {/* A refresh of the figures on screen failed: they stay, and this says so, with Try again. */}
      <Show when={staleReads().size > 0}>
        <div class={styles.banner} role="status" data-test-id="dashboard-refresh-notice">
          <span>{OVERVIEW.notRefreshed}</span>
          <button
            type="button"
            class={styles.bannerBtn}
            onClick={() => {
              void refreshDashboard()
              if (staleReads().has('heatmap')) void refetchHeatmap()
            }}
          >
            {WORDS.tryAgain}
          </button>
        </div>
      </Show>

      <Show when={emptyNote()}>
        {(note) => (
          <div class={styles.banner} data-test-id="dashboard-empty-month">
            <span>{note()}</span>
          </div>
        )}
      </Show>

      <div class={styles.focusBody} data-focus={focus()}>
        <Switch>
          <Match when={focus() === 'overview'}>
            <div class={styles.focusFade}>{renderOverview()}</div>
          </Match>
          <Match when={focus() === 'spending'}>
            <div class={styles.focusFade}>{renderSpending()}</div>
          </Match>
          <Match when={focus() === 'subscriptions'}>
            <div class={styles.focusFade}>{renderSubscriptions()}</div>
          </Match>
          <Match when={focus() === 'wealth'}>
            <div class={styles.focusFade}>{renderWealth()}</div>
          </Match>
          <Match when={focus() === 'progress'}>
            <div class={styles.focusFade}>{renderProgress()}</div>
          </Match>
        </Switch>
      </div>

      <TraceDrawer
        trace={activeTrace()}
        onClose={() => {
          setTrace(null)
        }}
      />

      <billEditor.Dialog />
    </div>
  )
}
