/**
 * Redesigned Dashboard (brand redesign, behind core/redesignGate.ts).
 *
 * PR 1 shell: one-row responsive header, five focus presets, 12-column grid, flat card frames with
 * in-place loading states, and real widgets placed per preset. Sankey and Budget Radar leave the
 * dashboard. PRs 2 to 6 replace the charts, Summary-driven hero, motion layer and preset details.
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
import { parseTagIdParam } from '../../../../shared/tagFilter'
import BadgeRail from '../../components/BadgeRail'
import ChartWrapper from '../../components/ChartWrapper'
import BudgetAlertsCard from '../../components/Dashboard/BudgetAlertsCard'
import RecurringInsightsCard from '../../components/Dashboard/RecurringInsightsCard'
import SavingsGauge from '../../components/Dashboard/SavingsGauge'
import DataScopeInfo from '../../components/DataScopeInfo'
import DashboardNextStep from '../../components/guidance/DashboardNextStep'
import { TotalsOnlyNote } from '../../components/WidgetBoundary'
import { api, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { householdProfileIds } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { circlesProfileName } from '../../core/circlesProfile'
import {
  DEFAULT_VISIBLE,
  DEFAULT_WIDGET_ORDER,
  loadWidgetPrefs,
  WIDGET_STORAGE_KEY,
} from '../../core/dashboardWidgets'
import { entityVersion } from '../../core/dataVersions'
import { gettingStartedKnown, gettingStartedRecord } from '../../core/gettingStarted'
import { useGuidance } from '../../core/guidance'
import { withinTime } from '../../core/loadFailure'
import { gatedSource, refetchOnActive } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { theme } from '../../core/theme'
import { localToday, monthPeriod, periodsEqual, toRange, toYYYYMM } from '../../utils/period'
import { daysToDue, dueDateLabel, dueInWords, nextDue } from '../billDue'
import {
  emptyMonthNote,
  latestMonthWithEntries,
  monthChange,
  takeWeekOneMonth,
} from '../dashboardMonth'
import DashboardCard from './DashboardCard'
import {
  loadInitialFocus,
  parseFocusFromHash,
  persistFocus,
  persistTagHash,
} from './dashboardFocus'
import DashboardHeader from './DashboardHeader'
import styles from './DashboardRedesign.module.css'
import type * as Models from '../../types/models'
import type { Period } from '../../utils/period'
import type { DashboardFocus } from './dashboardFocus'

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

export default function DashboardRedesign() {
  const state = useAppState()
  const { period, setPeriod, helpers } = usePeriod()
  const guidance = useGuidance('dashboard')

  const [focus, setFocusSignal] = createSignal<DashboardFocus>(loadInitialFocus())
  const [selectedTagId, setSelectedTagIdSignal] = createSignal<number | null>(readHashTagId())
  const [includeExcluded, setIncludeExcluded] = createSignal(false)

  const initialPrefs = loadWidgetPrefs()
  const [visibleWidgets, setVisibleWidgets] = createSignal<string[]>(initialPrefs.visible)

  const [metrics, setMetrics] = createSignal<Models.DashboardMetrics | null>(null)
  const [monthlyData, setMonthlyData] = createSignal<Models.DashboardChartData | null>(null)
  const [loadingMetrics, setLoadingMetrics] = createSignal(true)
  const [loadingCharts, setLoadingCharts] = createSignal(true)
  const [metricsError, setMetricsError] = createSignal<string | null>(null)
  const [chartsError, setChartsError] = createSignal<string | null>(null)

  const focusYm = () => {
    const [y, m] = toYYYYMM(period()).split('-').map(Number)
    return { year: y, month: m }
  }

  const selectFocus = (next: DashboardFocus) => {
    setFocusSignal(next)
    persistFocus(next)
  }

  const selectTag = (id: number | null) => {
    setSelectedTagIdSignal(id)
    persistTagHash(id)
  }

  const toggleWidget = (id: string) => {
    setVisibleWidgets((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      try {
        localStorage.setItem(
          WIDGET_STORAGE_KEY,
          JSON.stringify({ visibleWidgets: next, widgetOrder: DEFAULT_WIDGET_ORDER })
        )
      } catch {
        /* ignore storage quota */
      }
      return next
    })
  }

  const resetWidgets = () => {
    const next = [...DEFAULT_VISIBLE]
    setVisibleWidgets(next)
    try {
      localStorage.setItem(
        WIDGET_STORAGE_KEY,
        JSON.stringify({ visibleWidgets: next, widgetOrder: DEFAULT_WIDGET_ORDER })
      )
    } catch {
      /* ignore storage quota */
    }
  }

  const isVisible = (id: string) => visibleWidgets().includes(id)

  const onHashChange = () => {
    const raw = window.location.hash.replace(/^#/, '')
    const q = raw.indexOf('?')
    const route = q < 0 ? raw : raw.slice(0, q)
    if (route !== '' && route !== 'dashboard') return
    const nextFocus = parseFocusFromHash(window.location.hash)
    if (nextFocus) setFocusSignal(nextFocus)
    const nextTag = readHashTagId()
    if (nextTag !== null) setSelectedTagIdSignal(nextTag)
  }
  window.addEventListener('hashchange', onHashChange)
  onCleanup(() => {
    window.removeEventListener('hashchange', onHashChange)
  })

  const [tagsResource] = createResource(
    gatedSource('dashboard', () => [state.profileVersion, entityVersion('tags')].join('|')),
    async () => api.getTags().catch(() => [] as Models.Tag[])
  )
  const tags = () => tagsResource.latest ?? []
  const activeTag = createMemo(() => tags().find((t) => t.id === selectedTagId()) ?? null)

  createEffect(() => {
    const id = selectedTagId()
    if (id !== null && tagsResource.latest && !tagsResource.latest.some((t) => t.id === id)) {
      selectTag(null)
    }
  })

  const refreshDashboard = async () => {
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

    setLoadingMetrics(metrics() === null)
    setLoadingCharts(monthlyData() === null)

    const metricsPromise = withinTime(
      api.getDashboard(month, year, dateFrom, dateTo, isAll, includeExcluded(), selectedTagId())
    )
      .then((value) => {
        batch(() => {
          setMetrics(value)
          setMetricsError(null)
          setLoadingMetrics(false)
        })
      })
      .catch(() => {
        batch(() => {
          setMetricsError('Check your connection and try again.')
          setLoadingMetrics(false)
        })
      })

    const chartsPromise = Promise.allSettled([
      withinTime(api.getDashboardCharts(12, includeExcluded(), selectedTagId())),
      withinTime(api.getNetWorth()),
    ]).then(([chartsRead, nwRead]) => {
      const chartsData = chartsRead.status === 'fulfilled' ? chartsRead.value : null
      const nwData = nwRead.status === 'fulfilled' ? nwRead.value : null
      if (!chartsData && !nwData) {
        batch(() => {
          setChartsError('Check your connection and try again.')
          setLoadingCharts(false)
        })
        return
      }
      const monthly = chartsData?.monthly ?? []
      const timeline = Array.isArray(nwData?.timeline) ? nwData.timeline : []
      batch(() => {
        setMonthlyData({
          months: monthly,
          labels: timeline.map((t) => formatDate(t.month, 'month')),
          monthlyLabels: monthly.map((m) => formatDate(m.month, 'month')),
          income: monthly.map((m) => m.income || 0),
          expenses: monthly.map((m) => m.expense || 0),
          netWorth: timeline.map((t) => t.balance),
        })
        setChartsError(null)
        setLoadingCharts(false)
      })
    })

    await Promise.all([metricsPromise, chartsPromise])
  }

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

  const keptAmount = () => (metrics()?.totalIncome ?? 0) - (metrics()?.totalExpenses ?? 0)
  const periodText = () => helpers.label(period())

  const [emptyMonth, setEmptyMonth] = createSignal<{ note: string; shown: Period } | null>(null)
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
      const hasThisMonth = months.some((m) => m.month === current)
      if (!chosen && latest === null && !hasThisMonth) return
      if (!takeWeekOneMonth() || latest === null) return
      const shown = monthPeriod(Number(latest.slice(0, 4)), Number(latest.slice(5, 7)) - 1)
      setEmptyMonth({ note: emptyMonthNote(current, latest), shown })
      setPeriod(shown)
    })
  })
  const emptyNote = () => {
    const jumped = emptyMonth()
    return jumped && periodsEqual(period(), jumped.shown) ? jumped.note : null
  }

  const expenseCategories = createMemo(() => {
    const raw = metrics()?.expenseByCategory ?? []
    return raw
      .map((item) => ({
        name: item.category_name || 'Uncategorised',
        amount: item.amount ?? 0,
      }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6)
  })

  const maxCategoryAmount = () => expenseCategories()[0]?.amount ?? 1

  const upcomingBills = createMemo(() => {
    const list = metrics()?.upcomingBills ?? []
    return [...list].sort((a, b) => daysToDue(a) - daysToDue(b)).slice(0, 5)
  })

  const recentEntries = createMemo(() => (metrics()?.recentTransactions ?? []).slice(0, 6))

  const selectedProfileNames = () => state.profiles.map((p) => p.name)
  const circlesProfile = () =>
    circlesProfileName(state.currentProfile?.id ?? 0, householdProfileIds(), state.profiles)
  const toggleIncludeExcluded = () => setIncludeExcluded((v) => !v)

  const netWorthDelta = () => {
    const delta = metrics()?.momBalanceDelta
    if (delta === undefined || delta === null || period().mode !== 'month') return null
    return monthChange(delta, toYYYYMM(period()), getLocalCurrency())
  }

  const renderOverview = () => (
    <>
      <DashboardNextStep view={guidance} profile={circlesProfile} />

      <div class={styles.grid}>
        <DashboardCard
          title="Kept each month"
          sentence={
            metrics()
              ? `You kept ${money(keptAmount())} of ${money(metrics()!.totalIncome || 0)} in ${periodText()}.`
              : `Monthly income and expenses ending ${periodText()}.`
          }
          loading={loadingCharts()}
          loadingVariant="plot"
          minBodyHeight={250}
          error={chartsError()}
          onRetry={() => void refreshDashboard()}
          testId="dashboard-charts"
          tourAnchor="dashboard-charts"
          class={`${styles.span8} ${styles.heroLeft} ${styles.heroCard}`}
        >
          <Show when={monthlyData()}>
            {(chart) => (
              <ChartWrapper
                type="bar"
                height={250}
                data={{
                  labels: chart().monthlyLabels,
                  datasets: [
                    {
                      label: 'Kept',
                      data: chart().income.map((inc, i) => inc - (chart().expenses[i] ?? 0)),
                      backgroundColor: theme.getChartColors().primary,
                      borderRadius: 4,
                    },
                  ],
                }}
                options={{
                  plugins: { legend: { display: false } },
                }}
              />
            )}
          </Show>
        </DashboardCard>

        <Show when={isVisible('metrics')}>
          <DashboardCard
            title="Summary"
            sentence={`Four figures for ${periodText()}.`}
            loading={loadingMetrics()}
            minBodyHeight={250}
            error={metricsError()}
            onRetry={() => void refreshDashboard()}
            testId="dashboard-metrics"
            tourAnchor="dashboard-metrics"
            class={`${styles.span4} ${styles.heroRight} ${styles.heroCard} ${styles.phoneFirst}`}
          >
            <div class={styles.metricList}>
              <div class={styles.metricRow} data-test-id="dashboard-metric-networth">
                <div>
                  <span class={styles.metricLabel}>
                    Net worth
                    <DataScopeInfo
                      text="Sum of all account balances right now (not period-filtered)"
                      metricKind="balance"
                      scope={metrics()?.dataScope ?? null}
                      profiles={selectedProfileNames()}
                      testId="dashboard-scope-networth"
                    />
                  </span>
                  <Show when={netWorthDelta()}>
                    {(delta) => (
                      <span class={styles.metricDelta} data-test-id="dashboard-metric-change">
                        {delta().arrow} {delta().amount} {delta().against}
                      </span>
                    )}
                  </Show>
                </div>
                <span class={styles.metricValue} data-test-id="dashboard-metric-networth-value">
                  {money(metrics()?.balance ?? 0)}
                </span>
              </div>

              <div class={styles.metricRow} data-test-id="dashboard-metric-income">
                <span class={styles.metricLabel}>
                  Income
                  <DataScopeInfo
                    text={`Sum of income transactions in ${periodText()}`}
                    metricKind="income"
                    scope={metrics()?.dataScope ?? null}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-income"
                  />
                </span>
                <span class={`${styles.metricValue} ${styles.metricIncome}`}>
                  {money(metrics()?.totalIncome ?? 0)}
                </span>
              </div>

              <div class={styles.metricRow} data-test-id="dashboard-metric-expenses">
                <span class={styles.metricLabel}>
                  Expenses
                  <DataScopeInfo
                    text={`Sum of expense transactions in ${periodText()}`}
                    metricKind="expense"
                    scope={metrics()?.dataScope ?? null}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-expenses"
                  />
                </span>
                <span class={`${styles.metricValue} ${styles.metricExpense}`}>
                  {money(metrics()?.totalExpenses ?? 0)}
                </span>
              </div>

              <div class={styles.metricRow} data-test-id="dashboard-metric-balance">
                <span class={styles.metricLabel}>
                  Kept
                  <DataScopeInfo
                    text={`Income minus expenses in ${periodText()}`}
                    metricKind="all"
                    scope={metrics()?.dataScope ?? null}
                    profiles={selectedProfileNames()}
                    tagName={activeTag()?.name ?? null}
                    onToggleIncludeExcluded={toggleIncludeExcluded}
                    testId="dashboard-scope-balance"
                  />
                </span>
                <span class={styles.metricValue}>{money(keptAmount())}</span>
              </div>
            </div>
          </DashboardCard>
        </Show>

        <div
          class={`${styles.span12} ${styles.grid}`}
          data-test-id="dashboard-overview-deck"
          data-tour="overview-deck"
        >
          <DashboardCard
            title="Where it went"
            sentence={`Spending by category in ${periodText()}.`}
            loading={loadingMetrics()}
            empty={!loadingMetrics() && expenseCategories().length === 0}
            emptyMessage={`No categorised expenses in ${periodText()} yet.`}
            class={`${styles.span4} ${styles.tabletHalf}`}
          >
            <div class={styles.listRows}>
              <For each={expenseCategories()}>
                {(cat) => (
                  <div class={styles.listRow}>
                    <div style={{ flex: '1 1 auto', 'min-width': 0 }}>
                      <div class={styles.rowPrimary}>{cat.name}</div>
                      <div class={styles.barTrack}>
                        <div
                          class={styles.barFill}
                          style={{
                            width: `${Math.round((cat.amount / maxCategoryAmount()) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <span class={styles.rowAmount}>{money(cat.amount)}</span>
                  </div>
                )}
              </For>
            </div>
          </DashboardCard>

          <Show when={isVisible('upcoming-bills')}>
            <DashboardCard
              title="Upcoming"
              sentence="Scheduled bills coming up next."
              loading={loadingMetrics()}
              empty={!loadingMetrics() && upcomingBills().length === 0}
              emptyMessage="No upcoming bills scheduled."
              class={`${styles.span4} ${styles.tabletHalf}`}
            >
              <Show
                when={!activeIsTotalsOnly()}
                fallback={<TotalsOnlyNote id="upcoming-bills" title="Upcoming" />}
              >
                <div class={styles.listRows}>
                  <For each={upcomingBills()}>
                    {(bill, idx) => {
                      const days = () => daysToDue(bill)
                      const isSoonestUrgent = () => idx() === 0 && days() >= 0 && days() <= 3
                      return (
                        <div class={styles.listRow}>
                          <div style={{ 'min-width': 0 }}>
                            <div class={styles.rowPrimary}>{bill.name}</div>
                            <div class={styles.rowMeta}>
                              {dueDateLabel(nextDue(bill))}{' '}
                              <Show when={isSoonestUrgent()} fallback={dueInWords(days())}>
                                <span class={styles.warmUrgent}>
                                  <span class={styles.warmDot} aria-hidden="true" />
                                  {dueInWords(days())}
                                </span>
                              </Show>
                            </div>
                          </div>
                          <span class={styles.rowAmount}>{money(bill.amount)}</span>
                        </div>
                      )
                    }}
                  </For>
                </div>
              </Show>
            </DashboardCard>
          </Show>

          <DashboardCard
            title="Recent entries"
            sentence={`Latest transactions recorded for ${periodText()}.`}
            loading={loadingMetrics()}
            empty={!loadingMetrics() && recentEntries().length === 0}
            emptyMessage={`No entries in ${periodText()} yet. Add the first one with the add button.`}
            testId="dashboard-transactions"
            class={`${styles.span4} ${styles.tabletFull}`}
          >
            <Show
              when={!activeIsTotalsOnly()}
              fallback={<TotalsOnlyNote id="recent-transactions" title="Recent entries" />}
            >
              <div class={styles.listRows}>
                <For each={recentEntries()}>
                  {(tx) => (
                    <div class={styles.listRow} data-test-id="dashboard-transaction-item">
                      <div style={{ 'min-width': 0 }}>
                        <div class={styles.rowPrimary}>
                          {tx.description || tx.category_name || 'Transaction'}
                        </div>
                        <div class={styles.rowMeta}>{formatDate(tx.date)}</div>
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

        <Show when={isVisible('badges')}>
          <div class={styles.span12}>
            <BadgeRail />
          </div>
        </Show>
      </div>
    </>
  )

  const renderSpending = () => (
    <div class={styles.grid}>
      <DashboardCard
        title="Budget pace"
        sentence={`Category spending against monthly limits in ${periodText()}.`}
        class={`${styles.span12} ${styles.heroCard}`}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="budget-alerts" title="Budget pace" />}
        >
          <BudgetAlertsCard />
        </Show>
      </DashboardCard>
    </div>
  )

  const renderSubscriptions = () => (
    <div class={styles.grid}>
      <DashboardCard
        title="Recurring payments"
        sentence="Active subscriptions and regular bills."
        class={`${styles.span8} ${styles.heroLeft} ${styles.heroCard}`}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recurring-insights" title="Recurring payments" />}
        >
          <RecurringInsightsCard />
        </Show>
      </DashboardCard>

      <DashboardCard
        title="Upcoming bills"
        sentence="Scheduled bills ordered by due date."
        loading={loadingMetrics()}
        empty={!loadingMetrics() && upcomingBills().length === 0}
        emptyMessage="No recurring bills scheduled."
        class={`${styles.span4} ${styles.heroRight}`}
      >
        <div class={styles.listRows}>
          <For each={upcomingBills()}>
            {(bill) => (
              <div class={styles.listRow}>
                <div style={{ 'min-width': 0 }}>
                  <div class={styles.rowPrimary}>{bill.name}</div>
                  <div class={styles.rowMeta}>{dueDateLabel(nextDue(bill))}</div>
                </div>
                <span class={styles.rowAmount}>{money(bill.amount)}</span>
              </div>
            )}
          </For>
        </div>
      </DashboardCard>
    </div>
  )

  const renderWealth = () => (
    <div class={styles.grid}>
      <DashboardCard
        title="Net worth"
        sentence={`Net worth trajectory ending ${periodText()}.`}
        loading={loadingCharts()}
        loadingVariant="plot"
        minBodyHeight={260}
        error={chartsError()}
        onRetry={() => void refreshDashboard()}
        class={`${styles.span8} ${styles.heroLeft} ${styles.heroCard}`}
      >
        <Show when={monthlyData()}>
          {(chart) => (
            <ChartWrapper
              type="line"
              height={260}
              data={{
                labels: chart().labels,
                datasets: [
                  {
                    label: 'Net worth',
                    data: chart().netWorth,
                    borderColor: theme.getChartColors().primary,
                    fill: false,
                    tension: 0,
                  },
                ],
              }}
              options={{ plugins: { legend: { display: false } } }}
            />
          )}
        </Show>
      </DashboardCard>

      <div class={`${styles.span4} ${styles.heroRight}`}>
        <SavingsGauge view={guidance()} profile={circlesProfile()} />
      </div>
    </div>
  )

  const renderProgress = () => (
    <div class={styles.grid}>
      <div class={styles.span12}>
        <DashboardNextStep view={guidance} profile={circlesProfile} />
      </div>
      <div class={styles.span12}>
        <BadgeRail />
      </div>
    </div>
  )

  return (
    <div class={styles.page} data-test-id="dashboard-container">
      <DashboardHeader
        focus={focus()}
        onSelectFocus={selectFocus}
        tags={tags()}
        selectedTagId={selectedTagId()}
        onSelectTag={selectTag}
        onRefresh={() => void refreshDashboard()}
        visibleWidgets={visibleWidgets()}
        onToggleWidget={toggleWidget}
        onResetWidgets={resetWidgets}
      />

      <Show when={activeTag()}>
        {(tag) => (
          <div class={styles.banner} data-test-id="dashboard-tag-banner">
            <span>
              Filtered by tag: <span class={styles.bannerStrong}>{tag().name}</span>
            </span>
            <button
              type="button"
              class={styles.bannerBtn}
              data-test-id="dashboard-tag-clear"
              onClick={() => {
                selectTag(null)
              }}
            >
              Clear
            </button>
          </div>
        )}
      </Show>

      <Show when={emptyNote()}>
        {(note) => (
          <div class={styles.banner} data-test-id="dashboard-empty-month">
            <span>{note()}</span>
          </div>
        )}
      </Show>

      <Switch>
        <Match when={focus() === 'overview'}>{renderOverview()}</Match>
        <Match when={focus() === 'spending'}>{renderSpending()}</Match>
        <Match when={focus() === 'subscriptions'}>{renderSubscriptions()}</Match>
        <Match when={focus() === 'wealth'}>{renderWealth()}</Match>
        <Match when={focus() === 'progress'}>{renderProgress()}</Match>
      </Switch>
    </div>
  )
}
