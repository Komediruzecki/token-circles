import { createMemo, createResource, For, Show } from 'solid-js'
import { getCategorySvg } from '../../components/CategoryIcon'
import { HeatGrid, LineChart, RankedBars } from '../../components/charts'
import { TotalsOnlyNote } from '../../components/WidgetBoundary'
import { answered } from '../../core/answered'
import { apiHouseholdGet, formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { cardFailure, withinTime } from '../../core/loadFailure'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { daysToDue, nextDue } from '../billDue'
import { createBillEditorLauncher } from '../billsRedesign/billEditorLauncher'
import BudgetOrbit from './BudgetOrbit'
import DashboardCard from './DashboardCard'
import styles from './SpendingView.module.css'
import type { HeatDay, RankedBarItem } from '../../components/charts'
import type * as Models from '../../types/models'
import type { Period } from '../../utils/period'
import type { OrbitBillDot } from './BudgetOrbit'

let orbitDrawnOnce = false

export function resetOrbitDrawState(): void {
  orbitDrawnOnce = false
}

export interface BudgetSummaryRow {
  id: number
  category_id: number
  category_name?: string | null
  amount: number
  effective_budget?: number
  spent: number
}

export interface SpendingViewProps {
  period: Period
  periodLabel: string
  year: number
  /** 1-based month (1..12). */
  month: number
  includeExcluded: boolean
  tagId: number | null
  metrics: Models.DashboardMetrics | null
  yearHeatmapDays: readonly HeatDay[]
  loadingMetrics: boolean
  /** Set when /api/dashboard failed: By category and Expense entries say so instead of
   *  showing nothing recorded. */
  metricsError?: string | null
  onRetryMetrics?: () => void
  /** Set when the daily heatmap failed: the pace chart and month calendar say so instead of
   *  drawing a month of zeros. */
  heatmapError?: string | null
  /** True while the daily heatmap has not answered yet: the pace and the calendar wait for it. */
  heatmapLoading?: boolean
  onRetryHeatmap?: () => void
  onCategoryTrace: (item: RankedBarItem) => void
  onDayTrace: (day: HeatDay) => void
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
const wholeMoney = (amount: number) =>
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

function daysInCalendarMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate()
}

function isoYm(year: number, month1: number): string {
  return `${year}-${String(month1).padStart(2, '0')}`
}

export default function SpendingView(props: SpendingViewProps) {
  const state = useAppState()
  const todayIso = () => localToday()

  const prevYm = createMemo(() => {
    if (props.month === 1) return { year: props.year - 1, month: 12 }
    return { year: props.year, month: props.month - 1 }
  })

  // Monthly budgets for the focused year/month (works for current and past months).
  const [budgetsResource, { refetch: refetchBudgets }] = createResource(
    gatedSource('dashboard', () => ({
      year: props.year,
      month: props.month,
      pv: state.profileVersion,
      v: entityVersion('budgets'),
      // The profile list can land after a read was refused: once it says the profile is shared as
      // totals only, read again (which asks for nothing), so the refusal gives way to the note.
      to: activeIsTotalsOnly(),
    })),
    async ({ year, month }) => {
      if (activeIsTotalsOnly()) return [] as BudgetSummaryRow[]
      const data = await withinTime(
        apiHouseholdGet<BudgetSummaryRow[]>(`/api/budgets/summary?year=${year}&month=${month}`)
      )
      return Array.isArray(data) ? data : []
    }
  )

  // If the focused month is January, also fetch the prior year's daily heatmap for December pace.
  const [prevYearHeat] = createResource(
    gatedSource('dashboard', () =>
      props.month === 1
        ? {
            year: props.year - 1,
            pv: state.profileVersion,
            v: entityVersion('analytics'),
            inc: props.includeExcluded,
            tagId: props.tagId,
          }
        : null
    ),
    async (src) => {
      const excl = src.inc ? '&include_excluded=1' : ''
      const tagQ = src.tagId ? `&tagId=${src.tagId}` : ''
      const res = await withinTime(
        apiHouseholdGet<{ dates: Record<string, number> }>(
          `/api/analytics/daily-heatmap?year=${src.year}&type=expense${excl}${tagQ}`
        )
      )
      return Object.entries(res.dates || {}).map(([date, amount]) => ({
        date,
        amount: amount || 0,
      }))
    }
  )

  const monthNameLabel = () => formatDate(isoYm(props.year, props.month), 'monthLong')
  const totalDays = () => daysInCalendarMonth(props.year, props.month)

  const dayOfMonth = createMemo(() => {
    const today = todayIso()
    const currentYm = today.slice(0, 7)
    const targetYm = isoYm(props.year, props.month)
    if (targetYm === currentYm) {
      return Math.min(totalDays(), Math.max(1, Number(today.slice(8, 10))))
    }
    if (targetYm < currentYm) return totalDays()
    return 1
  })

  const budgetsLatest = () => answered(budgetsResource)
  const prevYearHeatLatest = () => answered(prevYearHeat)
  // Until the budgets answer, nothing here may say there are none ("Set a budget"): a card says it
  // is loading instead, and an empty state only follows an answer that was empty.
  const budgetsAnswered = () => budgetsLatest() !== undefined
  const budgetsError = () => (budgetsResource.error ? cardFailure(budgetsResource.error) : null)
  const budgetsLoading = () => !budgetsAnswered() && budgetsError() === null
  const paceLoading = () => props.loadingMetrics || props.heatmapLoading === true

  const budgetRows = () => budgetsLatest() ?? []

  const totalBudget = createMemo(() =>
    budgetRows().reduce((sum, row) => sum + (row.effective_budget ?? row.amount ?? 0), 0)
  )

  const totalSpent = createMemo(() => {
    const fromBudgets = budgetRows().reduce((sum, row) => sum + (row.spent || 0), 0)
    // The metrics are the period's: a year's spending against one month's budget is not a pace.
    if (props.period.mode !== 'month') return fromBudgets
    const fromMetrics = props.metrics?.totalExpenses ?? 0
    return fromMetrics > 0 ? fromMetrics : fromBudgets
  })

  // A bill's dot on the orbit opens that bill in the editor, as an Upcoming row does (#825).
  const billEditor = createBillEditorLauncher()
  const orbitBill = (id: OrbitBillDot['id']) =>
    (props.metrics?.upcomingBills ?? []).find((bill) => bill.id === id)
  const orbitOpens = (id: OrbitBillDot['id']) => {
    const bill = orbitBill(id)
    return bill !== undefined && billEditor.opensBill(bill)
  }
  const openOrbitBill = (id: OrbitBillDot['id']) => {
    const bill = orbitBill(id)
    if (bill) billEditor.openBill(bill)
  }

  const monthBills = createMemo<OrbitBillDot[]>(() => {
    const targetYm = isoYm(props.year, props.month)
    const list = props.metrics?.upcomingBills ?? []
    const inMonth = list
      .map((bill) => {
        const iso = nextDue(bill).slice(0, 10)
        return { bill, iso, day: Number(iso.slice(8, 10)), ahead: daysToDue(bill) }
      })
      .filter((entry) => entry.iso.startsWith(targetYm))
      .sort((a, b) => a.ahead - b.ahead)

    let warmUsed = false
    return inMonth.map((entry) => {
      const warm = !warmUsed && entry.ahead >= 0 && entry.ahead <= 3
      if (warm) warmUsed = true
      return {
        id: entry.bill.id,
        name: entry.bill.name,
        amount: entry.bill.amount,
        day: entry.day,
        dueDate: entry.iso,
        warm,
      }
    })
  })

  const dailyMaps = createMemo(() => {
    const curPrefix = `${isoYm(props.year, props.month)}-`
    const prev = prevYm()
    const prevPrefix = `${isoYm(prev.year, prev.month)}-`

    const curByDay = new Map<number, number>()
    const prevByDay = new Map<number, number>()

    const allDays =
      props.month === 1
        ? [...props.yearHeatmapDays, ...(prevYearHeatLatest() ?? [])]
        : props.yearHeatmapDays

    for (const d of allDays) {
      const iso = d.date.slice(0, 10)
      const day = Number(iso.slice(8, 10))
      if (iso.startsWith(curPrefix)) {
        curByDay.set(day, (curByDay.get(day) ?? 0) + d.amount)
      } else if (iso.startsWith(prevPrefix)) {
        prevByDay.set(day, (prevByDay.get(day) ?? 0) + d.amount)
      }
    }
    return { curByDay, prevByDay }
  })

  const monthHeatmapDays = createMemo<HeatDay[]>(() => {
    const prefix = `${isoYm(props.year, props.month)}-`
    return props.yearHeatmapDays.filter((d) => d.date.startsWith(prefix))
  })

  const paceSeries = createMemo(() => {
    const days = dayOfMonth()
    const { curByDay, prevByDay } = dailyMaps()
    const points: Array<{ label: string; value: number }> = []
    const prevCumulative: number[] = []

    let curSum = 0
    let prevSum = 0
    for (let d = 1; d <= days; d++) {
      curSum += curByDay.get(d) ?? 0
      prevSum += prevByDay.get(d) ?? 0
      points.push({ label: `Day ${d}`, value: curSum })
      prevCumulative.push(prevSum)
    }
    return {
      points,
      prevCumulative,
      spentToDate: curSum > 0 ? curSum : totalSpent(),
      prevToDate: prevSum,
    }
  })

  const dailyAverage = () => paceSeries().spentToDate / Math.max(1, dayOfMonth())
  const paceDiff = () => paceSeries().spentToDate - paceSeries().prevToDate

  const paceSentence = createMemo(() => {
    const spent = paceSeries().spentToDate
    const prev = paceSeries().prevToDate
    const days = dayOfMonth()
    const avg = wholeMoney(dailyAverage())
    if (spent <= 0 && prev <= 0) {
      return `No expenses recorded for ${monthNameLabel()} yet.`
    }
    if (prev <= 0) {
      return `At ${avg} a day over ${days} ${days === 1 ? 'day' : 'days'}, you have spent ${wholeMoney(spent)} in ${monthNameLabel()}.`
    }
    const diff = spent - prev
    if (Math.abs(diff) < 1) {
      return `At ${avg} a day over ${days} ${days === 1 ? 'day' : 'days'}, spending matches last month's pace.`
    }
    const direction = diff < 0 ? 'under' : 'over'
    return `At ${avg} a day over ${days} ${days === 1 ? 'day' : 'days'}, you are ${wholeMoney(Math.abs(diff))} ${direction} last month's pace.`
  })

  // Limits are monthly. For a year or a range the bars are the period's spending, which the
  // drawer a bar opens lists: a month's limits beside a year's spending matched neither.
  const showsLimits = () => props.period.mode === 'month'
  const categorySentence = () =>
    showsLimits()
      ? `Category spending against ${monthNameLabel()} limits.`
      : `Category spending in ${props.periodLabel}.`

  const categoryItems = createMemo<RankedBarItem[]>(() => {
    const byId = new Map<
      number,
      { id: number | string; label: string; amount: number; limit?: number }
    >()
    for (const row of showsLimits() ? budgetRows() : []) {
      const limit = row.effective_budget ?? row.amount ?? 0
      byId.set(row.category_id, {
        id: row.category_id,
        label: row.category_name || 'Uncategorised',
        amount: row.spent || 0,
        limit: limit > 0 ? limit : undefined,
      })
    }
    for (const cat of props.metrics?.expenseByCategory ?? []) {
      const catAmt = cat.total ?? cat.amount ?? 0
      const id = typeof cat.category_id === 'number' ? cat.category_id : -1
      const existing =
        (id >= 0 ? byId.get(id) : undefined) ??
        [...byId.values()].find(
          (entry) => entry.label.toLowerCase() === (cat.category_name || '').toLowerCase()
        )
      if (existing) {
        if (catAmt > existing.amount) existing.amount = catAmt
      } else if (catAmt > 0) {
        byId.set(id >= 0 ? id : -(byId.size + 1), {
          id: cat.category_id ?? cat.category_name,
          label: cat.category_name || 'Uncategorised',
          amount: catAmt,
        })
      }
    }
    return [...byId.values()]
      .sort((a, b) => {
        const aOver = a.limit && a.amount > a.limit ? 1 : 0
        const bOver = b.limit && b.amount > b.limit ? 1 : 0
        if (aOver !== bOver) return bOver - aOver
        return b.amount - a.amount
      })
      .slice(0, 8)
      .map((item) => ({
        ...item,
        icon: getCategorySvg(item.label, 16),
      }))
  })

  const expenseEntries = createMemo(() =>
    (props.metrics?.recentTransactions ?? []).filter((tx) => tx.type === 'expense').slice(0, 8)
  )

  const animateOrbit = (() => {
    if (orbitDrawnOnce) return false
    orbitDrawnOnce = true
    return true
  })()

  const orbitSentence = () => {
    if (totalBudget() <= 0) return 'Set a budget to see what is left this month.'
    if (totalSpent() > totalBudget()) {
      return `${wholeMoney(totalSpent() - totalBudget())} over the ${monthNameLabel()} budget.`
    }
    return `${wholeMoney(totalBudget() - totalSpent())} left in your ${monthNameLabel()} budget.`
  }

  const todayGuidePercent = () => Math.round((dayOfMonth() / Math.max(1, totalDays())) * 100)

  return (
    <div class={styles.grid} data-test-id="dashboard-spending-view">
      <DashboardCard
        title="Budget orbit"
        sentence={budgetsAnswered() ? orbitSentence() : undefined}
        loading={budgetsLoading()}
        minBodyHeight={280}
        error={budgetsError()}
        onRetry={() => void refetchBudgets()}
        testId="spending-budget-orbit"
        class={styles.orbitCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="budget-alerts" title="Budget orbit" />}
        >
          <Show when={props.period.mode !== 'month'}>
            <p class={styles.periodNote} data-test-id="spending-monthly-note">
              Budgets are monthly. Showing {monthNameLabel()}.
            </p>
          </Show>
          <BudgetOrbit
            spent={totalSpent()}
            budget={totalBudget()}
            dayOfMonth={dayOfMonth()}
            daysInMonth={totalDays()}
            monthLabel={monthNameLabel()}
            bills={monthBills()}
            animateDraw={animateOrbit}
            opensBill={orbitOpens}
            onOpenBill={openOrbitBill}
          />
          <Show when={budgetsAnswered() && totalBudget() <= 0}>
            <a href="#budgets" class={styles.ctaLink} data-test-id="spending-set-budget-link">
              Open Budgets
            </a>
          </Show>
        </Show>
      </DashboardCard>

      <DashboardCard
        title="Spending pace"
        sentence={paceLoading() ? undefined : paceSentence()}
        loading={paceLoading()}
        loadingVariant="plot"
        minBodyHeight={280}
        error={props.heatmapError}
        onRetry={props.onRetryHeatmap}
        testId="spending-pace"
        class={styles.paceCol}
      >
        <div class={styles.paceStats}>
          <div class={styles.statItem}>
            <span class={styles.statLabel}>Spent so far</span>
            <span class={styles.statValue}>{money(paceSeries().spentToDate)}</span>
          </div>
          <div class={styles.statItem}>
            <span class={styles.statLabel}>Daily average</span>
            <span class={styles.statValue}>{money(dailyAverage())}</span>
          </div>
          <div class={styles.statItem}>
            <span class={styles.statLabel}>Same day last month</span>
            <span class={styles.statValue}>{money(paceSeries().prevToDate)}</span>
            <Show when={paceSeries().prevToDate > 0}>
              <span
                class={styles.statDelta}
                classList={{
                  [styles.statDeltaUnder]: paceDiff() < 0,
                  [styles.statDeltaOver]: paceDiff() > 0,
                }}
              >
                {paceDiff() < 0 ? '−' : '+'}
                {money(Math.abs(paceDiff()))}
              </span>
            </Show>
          </div>
        </div>

        <LineChart
          sentence={paceSentence()}
          seriesLabel="This month"
          points={paceSeries().points}
          secondary={{
            label: 'Last month',
            values: paceSeries().prevCumulative,
          }}
          includeZero={true}
          fillArea={true}
          height={196}
          testId="spending-pace-chart"
        />
      </DashboardCard>

      <DashboardCard
        title="By category"
        sentence={categorySentence()}
        loading={
          (props.loadingMetrics || (showsLimits() && budgetsLoading())) &&
          categoryItems().length === 0
        }
        empty={
          !props.loadingMetrics &&
          (!showsLimits() || budgetsAnswered()) &&
          categoryItems().length === 0
        }
        error={
          props.metricsError ??
          (showsLimits() && categoryItems().length === 0 ? budgetsError() : null)
        }
        onRetry={() => {
          props.onRetryMetrics?.()
          if (budgetsError() !== null) void refetchBudgets()
        }}
        emptyMessage={
          showsLimits()
            ? `No budgets or category spending in ${monthNameLabel()} yet.`
            : `No category spending in ${props.periodLabel} yet.`
        }
        testId="spending-by-category"
        class={styles.catCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="budget-alerts" title="By category" />}
        >
          <RankedBars
            sentence={categorySentence()}
            items={categoryItems()}
            guidePercent={showsLimits() && totalBudget() > 0 ? todayGuidePercent() : undefined}
            guideLabel={
              showsLimits() && totalBudget() > 0
                ? `Today · day ${dayOfMonth()} of ${totalDays()}`
                : undefined
            }
            testId="spending-category-bars"
            onItemTrace={props.onCategoryTrace}
          />
        </Show>
      </DashboardCard>

      <DashboardCard
        title={monthNameLabel()}
        sentence={`Daily spending calendar for ${monthNameLabel()}.`}
        loading={props.loadingMetrics || props.heatmapLoading === true}
        minBodyHeight={220}
        error={props.heatmapError}
        onRetry={props.onRetryHeatmap}
        testId="spending-month-calendar"
        class={styles.calCol}
      >
        <HeatGrid
          mode="month"
          year={props.year}
          month={props.month - 1}
          days={monthHeatmapDays()}
          today={todayIso()}
          sentence={`Daily spending in ${monthNameLabel()}.`}
          testId="spending-month-heatgrid"
          onDaySelect={props.onDayTrace}
        />
      </DashboardCard>

      <DashboardCard
        title="Expense entries"
        sentence={`Recent expenses in ${props.periodLabel}.`}
        loading={props.loadingMetrics}
        empty={!props.loadingMetrics && !activeIsTotalsOnly() && expenseEntries().length === 0}
        error={props.metricsError}
        onRetry={props.onRetryMetrics}
        emptyMessage={`No expenses recorded in ${props.periodLabel} yet.`}
        testId="spending-entries"
        class={styles.entriesCol}
      >
        <Show
          when={!activeIsTotalsOnly()}
          fallback={<TotalsOnlyNote id="recent-transactions" title="Expense entries" />}
        >
          <div class={styles.listRows}>
            <For each={expenseEntries()}>
              {(tx) => (
                <div class={styles.listRow}>
                  <div style={{ 'min-width': 0 }}>
                    <div class={styles.rowPrimary}>
                      {tx.description || tx.category_name || 'Expense'}
                    </div>
                    <div class={styles.rowMeta}>
                      {formatDate(tx.date)}
                      {tx.category_name ? ` · ${tx.category_name}` : ''}
                    </div>
                  </div>
                  <span class={styles.rowAmount}>−{money(Math.abs(tx.amount))}</span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </DashboardCard>

      <billEditor.Dialog />
    </div>
  )
}
