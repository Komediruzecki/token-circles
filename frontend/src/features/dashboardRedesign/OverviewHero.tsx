import { createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js'
import { BarChart, fitChartHeight, formatAxisAmount, LineChart } from '../../components/charts'
import { lookId } from '../../core/lookSignal'
import DashboardCard from './DashboardCard'
import styles from './OverviewHero.module.css'
import type { ReadState } from '../../components/Figure'
import type * as Models from '../../types/models'
import type { SummaryMetric } from './SummaryCard'

/** Beside a Summary of the usual height the plot is 240 px, with this much air left under it. */
const PLOT_AIR = 26
/** The plot takes what a taller Summary adds, up to a fifth more than its own width. */
const PLOT_FIT = { minRatio: 0, minPx: 240, maxRatio: 1.2, maxPx: 420 }

let heroDrawnOnce = false

/** Reset the once-per-visit hero draw flag (for tests). */
export function resetHeroDrawState(): void {
  heroDrawnOnce = false
}

/**
 * Strip the 4-digit year from `formatDate(ym, 'month')` ("Jan 2026" -> "Jan") so 12 monthly ticks
 * sit with generous breathing room on the X-axis while tooltips keep the full "Jan 2026" label.
 */
export function shortMonthTick(fullLabel: string): string {
  const trimmed = fullLabel.trim()
  const parts = trimmed.split(/\s+/)
  if (parts.length >= 2 && /^\d{4}$/.test(parts[parts.length - 1]!)) {
    return parts.slice(0, -1).join(' ')
  }
  return trimmed
}

export interface OverviewHeroProps {
  metric: SummaryMetric
  periodLabel: string
  /** Optional YYYY-MM for the active month period so the matching bar is highlighted. */
  selectedMonthIso?: string
  income: number
  expenses: number
  kept: number
  netWorth: number
  monthlyData: Models.DashboardChartData | null
  loading: boolean
  error: string | null
  onRetry: () => void
  onMonthTrace: (metric: SummaryMetric, label: string, value: number, monthIso?: string) => void
  animateDraw?: boolean
  /**
   * The summary's read (income, expenses, net worth) the sentence is worked out from: a bar
   * while it is out, no sentence when it failed. Ready when not given.
   */
  figures?: ReadState
  /** What the cards say when that read failed: the sentence says it too, never "€0 of €0". */
  figuresError?: string | null
  /** A month that has not started: what to say in place of what was earned, spent or kept. */
  notStarted?: string
  class?: string
}

export default function OverviewHero(props: OverviewHeroProps) {
  let plotWrapRef: HTMLDivElement | undefined
  const [firstVisitDraw, setFirstVisitDraw] = createSignal(false)

  // The two cards share a row's height. Where the Summary stacks its rows (a tablet held upright)
  // the plot takes what that adds, instead of standing over an empty band.
  const [plotHeight, setPlotHeight] = createSignal(PLOT_FIT.minPx)
  let sizes: ResizeObserver | undefined
  const watchPlot = (el: HTMLDivElement) => {
    plotWrapRef = el
    sizes?.disconnect()
    if (typeof ResizeObserver === 'undefined') return
    sizes = new ResizeObserver(() => {
      setPlotHeight(fitChartHeight(el.clientWidth, el.clientHeight - PLOT_AIR, PLOT_FIT))
    })
    sizes.observe(el)
  }
  onCleanup(() => sizes?.disconnect())

  const title = () => {
    if (props.metric === 'networth') return 'Net worth'
    if (props.metric === 'income') return 'Income each month'
    if (props.metric === 'expenses') return 'Expenses each month'
    return 'Kept each month'
  }

  const figuresKnown = () => (props.figures ?? 'ready') === 'ready'
  const sentence = (): string | undefined => {
    if (!figuresKnown() && !props.notStarted) {
      return props.figures === 'failed' ? (props.figuresError ?? undefined) : undefined
    }
    if (props.metric === 'networth') {
      return `Net worth stands at ${formatAxisAmount(props.netWorth)} across the last 12 months.`
    }
    if (props.notStarted) return props.notStarted
    if (props.metric === 'income') {
      return `You brought in ${formatAxisAmount(props.income)} in ${props.periodLabel}.`
    }
    if (props.metric === 'expenses') {
      return `You spent ${formatAxisAmount(props.expenses)} in ${props.periodLabel}.`
    }
    return `You kept ${formatAxisAmount(props.kept)} of ${formatAxisAmount(props.income)} in ${props.periodLabel}.`
  }

  const netWorthPoints = createMemo(() => {
    const data = props.monthlyData
    if (!data) return []
    const labels = data.labels.slice(-12)
    const values = data.netWorth.slice(-12)
    return labels.map((fullLabel, i) => ({
      label: shortMonthTick(fullLabel),
      tooltipTitle: fullLabel,
      value: values[i] ?? 0,
    }))
  })

  const monthlyBars = createMemo(() => {
    const data = props.monthlyData
    if (!data) return []
    const months = data.months?.slice(-12) ?? []
    const labels = data.monthlyLabels.slice(-12)
    const income = data.income.slice(-12)
    const expenses = data.expenses.slice(-12)

    return labels.map((fullLabel, i) => {
      const inc = income[i] ?? 0
      const exp = expenses[i] ?? 0
      let value = inc - exp
      if (props.metric === 'income') value = inc
      else if (props.metric === 'expenses') value = exp
      return {
        label: shortMonthTick(fullLabel),
        tooltipTitle: fullLabel,
        value,
        monthIso: months[i]?.month,
      }
    })
  })

  const highlightedBarIndex = createMemo(() => {
    const bars = monthlyBars()
    if (bars.length === 0) return 0
    if (props.selectedMonthIso) {
      const idx = bars.findIndex((b) => b.monthIso === props.selectedMonthIso)
      if (idx >= 0) return idx
    }
    return bars.length - 1
  })

  const isEmpty = () => {
    if (props.loading) return false
    return props.metric === 'networth' ? netWorthPoints().length === 0 : monthlyBars().length === 0
  }

  // Hero chart draws once when it first receives real data in a visit (320 ms).
  createEffect(() => {
    if (props.loading || isEmpty()) return
    if (!heroDrawnOnce) {
      heroDrawnOnce = true
      setFirstVisitDraw(true)
    }
  })

  // Row switches cross-fade in place over 120 ms instead of replaying the first-visit draw.
  createEffect(
    on(
      () => props.metric,
      () => {
        setFirstVisitDraw(false)
        if (plotWrapRef && typeof plotWrapRef.animate === 'function') {
          plotWrapRef.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: 120,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          })
        }
      },
      { defer: true }
    )
  )

  const shouldDraw = () => Boolean(props.animateDraw) || firstVisitDraw()

  return (
    <DashboardCard
      title={title()}
      sentence={sentence()}
      sentenceWaiting={props.figures === 'waiting'}
      loading={props.loading}
      loadingVariant="plot"
      minBodyHeight={260}
      error={props.error}
      onRetry={props.onRetry}
      empty={isEmpty()}
      emptyMessage={`No monthly history available for ${props.periodLabel} yet.`}
      testId="dashboard-charts"
      tourAnchor="dashboard-charts"
      class={props.class}
    >
      <div
        ref={watchPlot}
        class={styles.plotWrap}
        data-hero-animate-draw={shouldDraw() ? 'true' : 'false'}
      >
        <div class={styles.plot}>
          <Show
            when={props.metric === 'networth'}
            fallback={
              <BarChart
                sentence={sentence() ?? title()}
                seriesLabel={
                  props.metric === 'income'
                    ? 'Income'
                    : props.metric === 'expenses'
                      ? 'Expenses'
                      : 'Kept'
                }
                tone={
                  props.metric === 'income'
                    ? 'income'
                    : props.metric === 'expenses'
                      ? 'expense'
                      : 'ink'
                }
                bars={monthlyBars()}
                highlightIndex={highlightedBarIndex()}
                animateDraw={shouldDraw() && !lookId()}
                coins={lookId() !== null}
                height={plotHeight()}
                testId="overview-hero-bars"
                onBarTrace={(bar, idx) => {
                  props.onMonthTrace(
                    props.metric,
                    bar.tooltipTitle ?? bar.label,
                    bar.value,
                    monthlyBars()[idx]?.monthIso
                  )
                }}
              />
            }
          >
            <LineChart
              sentence={sentence() ?? title()}
              seriesLabel="Net worth"
              points={netWorthPoints()}
              includeZero={false}
              animateDraw={shouldDraw()}
              height={plotHeight()}
              testId="overview-hero-line"
              onPointTrace={(pt, idx) => {
                props.onMonthTrace(
                  'networth',
                  pt.tooltipTitle ?? pt.label,
                  pt.value,
                  props.monthlyData?.netWorthMonths?.slice(-12)[idx]
                )
              }}
            />
          </Show>
        </div>
      </div>
    </DashboardCard>
  )
}
