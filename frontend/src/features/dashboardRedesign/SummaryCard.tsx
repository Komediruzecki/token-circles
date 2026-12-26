import { createUniqueId, For, Match, onCleanup, Show, Switch } from 'solid-js'
import { formatPercent } from '../../../../shared/i18n/format'
import { iconSvgByKey } from '../../components/CategoryIcon'
import DataScopeInfo from '../../components/DataScopeInfo'
import { formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import { keptRoom, watchRoom } from '../../core/cardRoom'
import { createLongPressController } from '../../utils/useTraceTrigger'
import AnimatedFigure from './AnimatedFigure'
import DashboardCard, { LoadingBlocks } from './DashboardCard'
import { DASHBOARD_CARD } from './dashboardCard.messages'
import cardStyles from './DashboardCard.module.css'
import { SUMMARY } from './summary.messages'
import styles from './SummaryCard.module.css'
import type { DataScopeSummary } from '../../../../shared/dataScope'
import type { MonthChange } from '../dashboardMonth'

export const SUMMARY_METRICS = ['networth', 'income', 'expenses', 'kept'] as const
export type SummaryMetric = (typeof SUMMARY_METRICS)[number]

export const SUMMARY_METRIC_KEY = 'dashboard_summary_metric'

export function loadSavedSummaryMetric(): SummaryMetric {
  try {
    const raw = localStorage.getItem(SUMMARY_METRIC_KEY)
    if (raw && (SUMMARY_METRICS as readonly string[]).includes(raw)) {
      return raw as SummaryMetric
    }
  } catch {
    /* ignore storage failures */
  }
  return 'kept'
}

export function saveSummaryMetric(metric: SummaryMetric): void {
  try {
    localStorage.setItem(SUMMARY_METRIC_KEY, metric)
  } catch {
    /* ignore storage failures */
  }
}

export interface SummaryCardProps {
  selected: SummaryMetric
  onSelect: (metric: SummaryMetric) => void
  onTrace: (metric: SummaryMetric) => void
  periodLabel: string
  netWorth: number
  income: number
  expenses: number
  kept: number
  netWorthDelta: MonthChange | null
  incomeDelta: MonthChange | null
  expenseDelta: MonthChange | null
  scope: DataScopeSummary | null
  profiles: string[]
  tagName: string | null
  onToggleIncludeExcluded: () => void
  loading: boolean
  /** True while a new period or filter fetch is in flight for period-bound figures. */
  waitingPeriod?: boolean
  error: string | null
  empty: boolean
  onRetry: () => void
  class?: string
  /**
   * A month that has not started: when it starts, the bills due in it and its budget, in place of
   * figures that are all still zero. There is nothing to compare yet, so no change lines.
   */
  upcoming?: UpcomingMonth | null
  /**
   * The line under net worth's change: its property and loans, or the loans it leaves out
   * (netWorthParts.ts). None for a figure that is money alone.
   */
  netWorthLine?: { text: string; pieces?: readonly string[]; asks: boolean } | null
  /** A press on a line that asks: the loans not answered yet are asked about again. */
  onNetWorthLine?: () => void
  /** The net worth "i": what the figure sums. */
  netWorthScope?: string
}

export interface UpcomingBill {
  id: number
  name: string
  date: string
  amount: number
}

export interface UpcomingMonth {
  /** "January starts in 11 days." */
  starts: string
  /** The bills due in the month, by date. Loading and failed are never shown as zero. */
  bills:
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; list: UpcomingBill[]; total: number }
  /** The month's budget: null when none is set. */
  budget: { status: 'loading' } | { status: 'error' } | { status: 'ready'; amount: number | null }
  onRetry: () => void
}

/** The bills listed before "All N bills". */
export const UPCOMING_BILLS_SHOWN = 5

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

/** "38%"; a hair below zero is "0%", without a minus. */
const wholePercent = (percent: number) =>
  formatPercent(Math.round(percent) || 0, { maximumFractionDigits: 0, useGrouping: false })

type Tone = 'positive' | 'negative' | 'neutral'

interface ChangeLine {
  /** The app's arrow icon (CategoryIcon), and the word a screen reader says for it. */
  arrow?: { icon: 'arrow-up' | 'arrow-down' | 'arrow-right'; word: string }
  text: string
  tone: Tone
}

const ARROWS = { up: 'arrow-up', down: 'arrow-down', level: 'arrow-right' } as const

/** "€1,874.91 vs Nov": whole amounts lose their cents. */
function changeLine(change: MonthChange | null, invert = false): ChangeLine | null {
  if (!change) return null
  const amount = change.amount.replace(/[.,]00(?=\D*$)/, '')
  const up = change.direction === 'up'
  const tone: Tone =
    change.direction === 'level' ? 'neutral' : (invert ? !up : up) ? 'positive' : 'negative'
  const { direction } = change
  const arrow = { icon: ARROWS[direction], word: SUMMARY.arrow(direction) }
  return { arrow, text: `${amount} ${change.against}`, tone }
}

/**
 * The line's pieces, each kept whole ("€105,000 not counted" never splits): a line too long for
 * its row breaks after a separator, and the separator stays with the piece before it.
 */
function PartsText(props: { line: { text: string; pieces?: readonly string[] } }) {
  return (
    <Show when={props.line.pieces} fallback={props.line.text}>
      {(pieces) => (
        <For each={pieces()}>
          {(piece, i) => (
            <>
              <span class={styles.partsPiece}>
                {piece}
                {i() < pieces().length - 1 ? ' \u00b7' : ''}
              </span>
              {i() < pieces().length - 1 ? ' ' : ''}
            </>
          )}
        </For>
      )}
    </Show>
  )
}

/** Where a press on the row is the control's own, not a choice of the row. */
const OWN_CONTROL = '[data-info-tip], [data-summary-trace], [data-summary-parts]'

export default function SummaryCard(props: SummaryCardProps) {
  const radios: Partial<Record<SummaryMetric, HTMLButtonElement>> = {}
  const ids = createUniqueId()

  const longPress = createLongPressController<SummaryMetric>((metric) => {
    props.onTrace(metric)
  })

  const keptLine = (): ChangeLine => ({
    text:
      props.income > 0
        ? SUMMARY.ofIncome({ percent: wholePercent((props.kept / props.income) * 100) })
        : SUMMARY.incomeLessExpenses,
    tone: 'neutral',
  })

  const rows = () =>
    [
      {
        id: 'networth' as const,
        label: SUMMARY.figure('networth'),
        amount: props.netWorth,
        change: changeLine(props.netWorthDelta),
        rowTestId: 'dashboard-metric-networth',
        valueTestId: 'dashboard-metric-networth-value',
        scopeTestId: 'dashboard-scope-networth',
        scopeText: props.netWorthScope ?? SUMMARY.allAccounts,
        metricKind: 'balance' as const,
        includeTag: false,
        // The one figure the period never filters.
        today: true,
      },
      {
        id: 'income' as const,
        label: SUMMARY.figure('income'),
        amount: props.income,
        change: changeLine(props.incomeDelta),
        rowTestId: 'dashboard-metric-income',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-income',
        scopeText: SUMMARY.incomeIn({ period: props.periodLabel }),
        metricKind: 'income' as const,
        includeTag: true,
        today: false,
      },
      {
        id: 'expenses' as const,
        label: SUMMARY.figure('expenses'),
        amount: props.expenses,
        change: changeLine(props.expenseDelta, true),
        rowTestId: 'dashboard-metric-expenses',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-expenses',
        scopeText: SUMMARY.expensesIn({ period: props.periodLabel }),
        metricKind: 'expense' as const,
        includeTag: true,
        today: false,
      },
      {
        id: 'kept' as const,
        label: SUMMARY.figure('kept'),
        amount: props.kept,
        change: keptLine(),
        rowTestId: 'dashboard-metric-balance',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-balance',
        scopeText: SUMMARY.keptIn({ period: props.periodLabel }),
        metricKind: 'all' as const,
        includeTag: true,
        today: false,
      },
    ] as const

  const selectedIndex = () => Math.max(0, SUMMARY_METRICS.indexOf(props.selected))

  const handleRadioKeyDown = (e: KeyboardEvent, index: number) => {
    const n = SUMMARY_METRICS.length
    const next =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? (index + 1) % n
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? (index - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : null
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    const metric = SUMMARY_METRICS[next]!
    props.onSelect(metric)
    radios[metric]?.focus()
  }

  const fromOwnControl = (e: Event) =>
    e.target instanceof Element && e.target.closest(OWN_CONTROL) !== null

  const room = keptRoom('summary') ?? 0

  return (
    <DashboardCard
      title={SUMMARY.title}
      loading={props.loading}
      // Four 60 px rows, so loading and loaded keep one height on a phone; net worth's row 20 px
      // taller when it has a line of parts under its change. While loading: what the rows took last
      // time, with that line and in larger text too, or on a first visit what they take at this width.
      minBodyHeight={props.loading ? Math.max(room, 240) : props.netWorthLine ? 260 : 240}
      loadingBody={() => (
        <div class={styles.list}>
          <div class={styles.waitingRows}>
            <LoadingBlocks />
          </div>
        </div>
      )}
      error={props.error}
      onRetry={props.onRetry}
      empty={props.empty}
      emptyTitle={SUMMARY.noEntries({ period: props.periodLabel })}
      emptyMessage={SUMMARY.addFirst}
      testId="dashboard-metrics"
      tourAnchor="dashboard-metrics"
      class={`${props.class ?? ''}${props.netWorthLine ? ` ${styles.cardWithParts}` : ''}`}
    >
      <Show when={props.upcoming}>
        {(up) => {
          const bills = () => up().bills
          const ready = () => {
            const b = bills()
            return b.status === 'ready' ? b : null
          }
          const budget = () => up().budget
          return (
            <div class={styles.upcoming} data-test-id="summary-upcoming">
              <p class={styles.starts} data-test-id="summary-starts">
                {up().starts}
              </p>
              <div class={styles.ledger}>
                <Switch>
                  <Match when={bills().status === 'loading'}>
                    <div
                      class={styles.ledgerRow}
                      data-test-id="summary-upcoming-bills"
                      aria-busy="true"
                    >
                      <span class={styles.label}>{SUMMARY.billsDue}</span>
                      <span class={styles.placeholder} aria-hidden="true" />
                    </div>
                  </Match>
                  <Match when={bills().status === 'error'}>
                    <div
                      class={styles.ledgerRow}
                      data-test-id="summary-upcoming-bills"
                      role="alert"
                    >
                      <span class={styles.label}>{SUMMARY.billsNotLoaded}</span>
                      <button
                        type="button"
                        class={cardStyles.retryBtn}
                        data-test-id="summary-upcoming-retry"
                        onClick={() => {
                          up().onRetry()
                        }}
                      >
                        {DASHBOARD_CARD.retry}
                      </button>
                    </div>
                  </Match>
                  <Match when={ready()}>
                    {(b) => (
                      <>
                        <div class={styles.ledgerRow} data-test-id="summary-upcoming-bills">
                          <span class={styles.label}>{SUMMARY.bills(b().list.length)}</span>
                          <span class={styles.value}>{money(b().total)}</span>
                        </div>
                        <Show when={b().list.length > 0}>
                          <ul class={styles.bills}>
                            <For each={b().list.slice(0, UPCOMING_BILLS_SHOWN)}>
                              {(bill) => (
                                <li class={styles.bill} data-test-id="summary-upcoming-bill">
                                  <span class={styles.billName}>{bill.name}</span>
                                  <span class={styles.billDay}>
                                    {formatDate(bill.date, 'dayMonth')}
                                  </span>
                                  <span class={styles.billAmount}>{money(bill.amount)}</span>
                                </li>
                              )}
                            </For>
                          </ul>
                          <Show when={b().list.length > UPCOMING_BILLS_SHOWN}>
                            <a
                              class={styles.allBills}
                              href="#bills"
                              data-test-id="summary-upcoming-all-bills"
                            >
                              {SUMMARY.allBills(b().list.length)}
                            </a>
                          </Show>
                        </Show>
                      </>
                    )}
                  </Match>
                </Switch>
                <Switch>
                  <Match when={budget().status === 'loading'}>
                    <div
                      class={styles.ledgerRow}
                      data-test-id="summary-upcoming-budget"
                      aria-busy="true"
                    >
                      <span class={styles.label}>{SUMMARY.budget}</span>
                      <span class={styles.placeholder} aria-hidden="true" />
                    </div>
                  </Match>
                  <Match when={budget().status === 'error'}>
                    <div
                      class={styles.ledgerRow}
                      data-test-id="summary-upcoming-budget"
                      role="alert"
                    >
                      <span class={styles.label}>{SUMMARY.budgetNotLoaded}</span>
                      <Show when={bills().status !== 'error'}>
                        <button
                          type="button"
                          class={cardStyles.retryBtn}
                          data-test-id="summary-upcoming-retry"
                          onClick={() => {
                            up().onRetry()
                          }}
                        >
                          {DASHBOARD_CARD.retry}
                        </button>
                      </Show>
                    </div>
                  </Match>
                  <Match
                    when={(() => {
                      const b = budget()
                      return b.status === 'ready' && b.amount !== null ? b.amount : null
                    })()}
                  >
                    {(amount) => (
                      <div class={styles.ledgerRow} data-test-id="summary-upcoming-budget">
                        <span class={styles.label}>{SUMMARY.budget}</span>
                        <span class={styles.value}>{money(amount())}</span>
                      </div>
                    )}
                  </Match>
                </Switch>
              </div>
            </div>
          )
        }}
      </Show>
      <Show when={!props.upcoming}>
        <div
          ref={(el) => {
            onCleanup(watchRoom('summary', el))
          }}
          class={styles.list}
          classList={{ [styles.listWithParts]: Boolean(props.netWorthLine) }}
          role="radiogroup"
          aria-label={SUMMARY.figures}
        >
          <For each={rows()}>
            {(row, index) => {
              const isSelected = () => props.selected === row.id
              const labelId = `${ids}-${row.id}-label`
              const todayId = `${ids}-${row.id}-today`
              const figureId = `${ids}-${row.id}-figure`
              const changeId = `${ids}-${row.id}-change`
              return (
                // A press anywhere on the row that is not its "i" or Trace chooses it, as the long
                // press and the right click trace it. The radio inside is what a keyboard and a
                // screen reader reach; its label sits outside it, so the "i" after the label never
                // lies over the radio's hit area.
                <div
                  class={styles.row}
                  classList={{
                    [styles.rowSelected]: isSelected(),
                    [styles.rowBeforeSelected]: index() + 1 === selectedIndex(),
                  }}
                  data-test-id={row.rowTestId}
                  data-selected={isSelected() ? 'true' : undefined}
                  onClick={(e) => {
                    if (longPress.consumeFired()) return
                    if (fromOwnControl(e)) return
                    props.onSelect(row.id)
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    longPress.cancel()
                    props.onTrace(row.id)
                  }}
                  onPointerDown={(e) => {
                    if (fromOwnControl(e)) return
                    longPress.start(e, row.id)
                  }}
                  onPointerMove={(e) => {
                    longPress.move(e)
                  }}
                  onPointerUp={() => {
                    longPress.end()
                  }}
                  onPointerCancel={() => {
                    longPress.cancel()
                  }}
                >
                  <span class={styles.labelCell}>
                    <Show when={row.today}>
                      <span class={styles.today} id={todayId} data-test-id="summary-today">
                        {SUMMARY.today}
                      </span>
                    </Show>
                    <span class={styles.label} id={labelId} data-summary-label="">
                      {row.label}
                    </span>
                  </span>

                  <DataScopeInfo
                    text={row.scopeText}
                    metricKind={row.metricKind}
                    scope={props.scope}
                    profiles={props.profiles}
                    tagName={row.includeTag ? props.tagName : null}
                    onToggleIncludeExcluded={
                      row.includeTag ? props.onToggleIncludeExcluded : undefined
                    }
                    testId={row.scopeTestId}
                  />

                  <button
                    ref={(el) => {
                      radios[row.id] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isSelected()}
                    aria-labelledby={
                      row.today ? `${labelId} ${todayId} ${figureId}` : `${labelId} ${figureId}`
                    }
                    aria-describedby={changeId}
                    tabIndex={isSelected() ? 0 : -1}
                    class={styles.selectBtn}
                    data-test-id={`summary-select-${row.id}`}
                    on:keydown={(e) => {
                      handleRadioKeyDown(e, index())
                    }}
                  >
                    <span class={styles.figure} id={figureId}>
                      <AnimatedFigure
                        value={money(row.amount)}
                        waiting={row.id !== 'networth' && Boolean(props.waitingPeriod)}
                        class={styles.value}
                        testId={row.valueTestId}
                      />
                    </span>
                    <span
                      class={styles.delta}
                      classList={{
                        [styles.deltaPositive]: row.change?.tone === 'positive',
                        [styles.deltaNegative]: row.change?.tone === 'negative',
                      }}
                      id={changeId}
                      data-test-id="dashboard-metric-change"
                    >
                      <Show when={row.change?.arrow}>
                        {(arrow) => (
                          <span
                            class={styles.arrow}
                            role="img"
                            aria-label={arrow().word}
                            data-arrow={arrow().icon}
                          >
                            {iconSvgByKey(arrow().icon, 12)}
                          </span>
                        )}
                      </Show>
                      {row.change?.text}
                    </span>
                  </button>

                  <Show when={row.id === 'networth' ? props.netWorthLine : null}>
                    {(line) => (
                      <Show
                        when={line().asks}
                        fallback={
                          <span class={styles.parts} data-test-id="summary-networth-parts">
                            <PartsText line={line()} />
                          </span>
                        }
                      >
                        <button
                          type="button"
                          class={`${styles.parts} ${styles.partsAsk}`}
                          data-test-id="summary-networth-parts"
                          data-summary-parts=""
                          onClick={() => {
                            props.onNetWorthLine?.()
                          }}
                        >
                          <PartsText line={line()} />
                        </button>
                      </Show>
                    )}
                  </Show>

                  <button
                    type="button"
                    class={styles.traceBtn}
                    aria-label={SUMMARY.trace(row.id)}
                    data-test-id={`dashboard-trace-${row.id}`}
                    data-summary-trace=""
                    onClick={() => {
                      props.onTrace(row.id)
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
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
              )
            }}
          </For>
        </div>
      </Show>
    </DashboardCard>
  )
}
