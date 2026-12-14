import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js'
import DataScopeInfo from '../../components/DataScopeInfo'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { createLongPressController } from '../../utils/useTraceTrigger'
import AnimatedFigure from './AnimatedFigure'
import DashboardCard from './DashboardCard'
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
  offline: boolean
  onRetry: () => void
  class?: string
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

function compactDelta(change: MonthChange | null): string | null {
  if (!change) return null
  const amount = change.amount.replace(/[.,]00(?=\D*$)/, '')
  const against = change.against.replace(/\b([A-Z][a-z]{2})[a-z]+\b/, '$1')
  return `${change.arrow} ${amount} ${against}`
}

function deltaTone(
  change: MonthChange | null,
  invert = false
): 'positive' | 'negative' | 'neutral' {
  if (!change || change.direction === 'level') return 'neutral'
  const isUp = change.direction === 'up'
  return (invert ? !isUp : isUp) ? 'positive' : 'negative'
}

export default function SummaryCard(props: SummaryCardProps) {
  const [listEl, setListEl] = createSignal<HTMLDivElement | null>(null)
  const rowWrapRefs: Partial<Record<SummaryMetric, HTMLDivElement>> = {}
  const rowRefs: Partial<Record<SummaryMetric, HTMLButtonElement>> = {}
  const [markBox, setMarkBox] = createSignal<{ top: number; height: number } | null>(null)

  const longPress = createLongPressController<SummaryMetric>((metric) => {
    props.onTrace(metric)
  })

  const rows = () =>
    [
      {
        id: 'networth' as const,
        label: 'Net worth',
        amount: props.netWorth,
        delta: compactDelta(props.netWorthDelta),
        deltaTone: deltaTone(props.netWorthDelta),
        rowTestId: 'dashboard-metric-networth',
        valueTestId: 'dashboard-metric-networth-value',
        scopeTestId: 'dashboard-scope-networth',
        scopeText: 'Sum of all account balances right now (not period-filtered)',
        metricKind: 'balance' as const,
        tone: 'default' as const,
        includeTag: false,
      },
      {
        id: 'income' as const,
        label: 'Income',
        amount: props.income,
        delta: compactDelta(props.incomeDelta),
        deltaTone: deltaTone(props.incomeDelta),
        rowTestId: 'dashboard-metric-income',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-income',
        scopeText: `Sum of income transactions in ${props.periodLabel}`,
        metricKind: 'income' as const,
        tone: 'income' as const,
        includeTag: true,
      },
      {
        id: 'expenses' as const,
        label: 'Expenses',
        amount: props.expenses,
        delta: compactDelta(props.expenseDelta),
        deltaTone: deltaTone(props.expenseDelta, true),
        rowTestId: 'dashboard-metric-expenses',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-expenses',
        scopeText: `Sum of expense transactions in ${props.periodLabel}`,
        metricKind: 'expense' as const,
        tone: 'expense' as const,
        includeTag: true,
      },
      {
        id: 'kept' as const,
        label: 'Kept',
        amount: props.kept,
        delta:
          props.income > 0
            ? `${Math.round((props.kept / props.income) * 100)}% of income`
            : 'Income minus expenses',
        deltaTone: 'neutral' as const,
        rowTestId: 'dashboard-metric-balance',
        valueTestId: undefined,
        scopeTestId: 'dashboard-scope-balance',
        scopeText: `Income minus expenses in ${props.periodLabel}`,
        metricKind: 'all' as const,
        tone: 'default' as const,
        includeTag: true,
      },
    ] as const

  const selectedIndex = () => Math.max(0, SUMMARY_METRICS.indexOf(props.selected))

  const measureMark = (metric: SummaryMetric = props.selected) => {
    const rowEl = rowWrapRefs[metric]
    if (!rowEl || rowEl.offsetHeight <= 0) {
      setMarkBox(null)
      return
    }
    const inset = 9
    setMarkBox({
      top: rowEl.offsetTop + inset,
      height: Math.max(24, rowEl.offsetHeight - inset * 2),
    })
  }

  createEffect(() => {
    const list = listEl()
    const active = props.selected
    if (!list) {
      setMarkBox(null)
      return
    }
    measureMark(active)
    const raf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            measureMark(active)
          })
        : 0
    let alive = true
    const fontsReady = document.fonts?.ready
    if (fontsReady) {
      void fontsReady.then(() => {
        if (alive) measureMark(active)
      })
    }
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        measureMark(active)
      })
      ro.observe(list)
    }
    onCleanup(() => {
      alive = false
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      ro?.disconnect()
    })
  })

  const markStyle = () => {
    const box = markBox()
    if (box) {
      return {
        transform: `translateY(${box.top.toFixed(1)}px)`,
        height: `${box.height.toFixed(1)}px`,
      }
    }
    return { transform: `translateY(${selectedIndex() * 64 + 9}px)` }
  }

  const handleRowKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    let next = index
    if (e.key === 'ArrowDown') next = (index + 1) % SUMMARY_METRICS.length
    else if (e.key === 'ArrowUp')
      next = (index - 1 + SUMMARY_METRICS.length) % SUMMARY_METRICS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = SUMMARY_METRICS.length - 1

    const metric = SUMMARY_METRICS[next]!
    props.onSelect(metric)
    rowRefs[metric]?.focus()
  }

  return (
    <DashboardCard
      title="Summary"
      sentence={`Four figures for ${props.periodLabel}. Pick a row to chart it.`}
      loading={props.loading}
      minBodyHeight={260}
      error={props.error}
      onRetry={props.onRetry}
      empty={props.empty}
      emptyTitle={`No entries in ${props.periodLabel} yet.`}
      emptyMessage="Add the first one with the add button."
      testId="dashboard-metrics"
      tourAnchor="dashboard-metrics"
      class={props.class}
    >
      <Show when={props.offline}>
        <div class={styles.offlineBanner} data-test-id="dashboard-offline-note">
          Offline. Showing figures saved on this device.
        </div>
      </Show>

      <div ref={setListEl} class={styles.list} role="radiogroup" aria-label="Summary figures">
        <For each={rows()}>
          {(row, index) => {
            const isSelected = () => props.selected === row.id
            const isBeforeSelected = () => index() + 1 === selectedIndex()
            return (
              <div
                ref={(el) => {
                  rowWrapRefs[row.id] = el
                }}
                class={styles.row}
                classList={{
                  [styles.rowSelected]: isSelected(),
                  [styles.rowBeforeSelected]: isBeforeSelected(),
                }}
                data-test-id={row.rowTestId}
                onContextMenu={(e) => {
                  e.preventDefault()
                  longPress.cancel()
                  props.onTrace(row.id)
                }}
                onPointerDown={(e) => {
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
                <button
                  ref={(el) => {
                    rowRefs[row.id] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected()}
                  tabIndex={isSelected() ? 0 : -1}
                  class={styles.selectBtn}
                  data-test-id={`summary-select-${row.id}`}
                  onClick={() => {
                    if (longPress.consumeFired()) return
                    props.onSelect(row.id)
                  }}
                  on:keydown={(e) => {
                    handleRowKeyDown(e, index())
                  }}
                >
                  <span class={styles.labelCol}>
                    <span class={styles.label}>{row.label}</span>
                    <Show when={row.delta}>
                      {(d) => (
                        <span
                          class={styles.delta}
                          classList={{
                            [styles.deltaPositive]: row.deltaTone === 'positive',
                            [styles.deltaNegative]: row.deltaTone === 'negative',
                          }}
                          data-test-id={
                            row.id === 'networth' ? 'dashboard-metric-change' : undefined
                          }
                        >
                          {d()}
                        </span>
                      )}
                    </Show>
                  </span>
                  <AnimatedFigure
                    value={money(row.amount)}
                    waiting={row.id !== 'networth' && Boolean(props.waitingPeriod)}
                    class={`${styles.value}${
                      row.tone === 'income'
                        ? ` ${styles.valueIncome}`
                        : row.tone === 'expense'
                          ? ` ${styles.valueExpense}`
                          : ''
                    }`}
                    testId={row.valueTestId}
                  />
                </button>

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
                  type="button"
                  class={styles.traceBtn}
                  aria-label={`Trace ${row.label}`}
                  data-test-id={`dashboard-trace-${row.id}`}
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
        <span
          class={styles.mark}
          aria-hidden="true"
          data-test-id="summary-selected-mark"
          style={markStyle()}
        />
      </div>
    </DashboardCard>
  )
}
