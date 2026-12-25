import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { createLongPressController } from '../../utils/useTraceTrigger'
import ChartFrame from './ChartFrame'
import styles from './charts.module.css'
import ChartStrings from './ChartStrings'
import ChartTooltip from './ChartTooltip'
import { formatAxisAmount, niceScale, scaleY } from './scales'
import { stringsOfBar } from './stringLayout'
import { drawStrings, onFirstSeen, pluckStrings } from './stringMotion'

export interface BarDatum {
  label: string
  value: number
  tooltipTitle?: string
}

export type BarTone = 'ink' | 'primary' | 'income' | 'expense'

export interface BarChartProps {
  /** One-sentence description used as the chart's accessible name. */
  sentence: string
  seriesLabel: string
  bars: readonly BarDatum[]
  tone?: BarTone
  /** Index of the bar highlighted with a direct value label (defaults to last bar). */
  highlightIndex?: number
  /** `false` for a chart that takes the place of another: it stands drawn. Else it draws once. */
  animateDraw?: boolean
  height?: number
  testId?: string
  onBarTrace?: (bar: BarDatum, index: number) => void
}

const DEFAULT_VIEW_W = 640

/** Bars as bundles of strings under a line at their amount (stringLayout.ts), dashed below zero. */
export default function BarChart(props: BarChartProps) {
  let frameRef: HTMLDivElement | undefined
  let svgRef: SVGSVGElement | undefined
  const [viewW, setViewW] = createSignal(DEFAULT_VIEW_W)
  const viewH = () => props.height ?? 220
  const pad = { top: 26, right: 20, bottom: 28, left: 66 }
  const plotW = () => Math.max(120, viewW() - pad.left - pad.right)

  onMount(() => {
    const syncWidth = () => {
      const w = frameRef?.getBoundingClientRect().width ?? 0
      if (w > 0) setViewW(Math.max(260, Math.floor(w)))
    }
    syncWidth()
    if (typeof ResizeObserver !== 'undefined' && frameRef) {
      const ro = new ResizeObserver(syncWidth)
      ro.observe(frameRef)
      onCleanup(() => {
        ro.disconnect()
      })
    }
  })

  const [activeIndex, setActiveIndex] = createSignal<number | null>(null)
  const [focusIndex, setFocusIndex] = createSignal(0)
  const barRefs: SVGGElement[] = []

  const longPress = createLongPressController<{ bar: BarDatum; index: number }>(
    ({ bar, index }) => {
      props.onBarTrace?.(bar, index)
    }
  )

  const scale = createMemo(() =>
    niceScale(
      props.bars.map((b) => b.value),
      { includeZero: true, targetTicks: 4 }
    )
  )

  const plotBottom = () => viewH() - pad.bottom
  const zeroY = () => scaleY(0, scale().min, scale().max, pad.top, plotBottom())

  const highlightIdx = () =>
    props.highlightIndex !== undefined ? props.highlightIndex : Math.max(0, props.bars.length - 1)

  const toneClass = () =>
    props.tone === 'income' ? styles.toneIncome : props.tone === 'expense' ? styles.toneExpense : ''

  const tooltipTone = (): 'default' | 'positive' | 'negative' => {
    if (props.tone === 'income') return 'positive'
    if (props.tone === 'expense') return 'negative'
    return 'default'
  }

  const slot = () => plotW() / Math.max(1, props.bars.length)
  /**
   * How far a bar's top line goes past its strings on each side: 1 px, less where that would touch the
   * next one. Its rounded ends add 1 px more.
   */
  const capPast = (width: number) =>
    Math.max(-width / 2, Math.min(1, (slot() * 0.9 - width) / 2 - 1))

  const barRects = createMemo(() => {
    const list = props.bars
    // 10 px at least while the months have the room, and always clear of its neighbours.
    const barW = Math.min(40, Math.max(slot() * 0.6, Math.min(10, slot() * 0.64)))
    const s = scale()
    const baseY = zeroY()
    return list.map((bar, i) => {
      const cx = pad.left + slot() * (i + 0.5)
      const valY = scaleY(bar.value, s.min, s.max, pad.top, plotBottom())
      const top = Math.min(baseY, valY)
      const h = Math.max(2, Math.abs(valY - baseY))
      return {
        bar,
        index: i,
        cx,
        x: cx - barW / 2,
        y: top,
        valY,
        width: barW,
        height: h,
      }
    })
  })

  const strings = createMemo(() =>
    barRects().flatMap((r) =>
      stringsOfBar(
        r.index,
        props.bars.length,
        r.x,
        r.width,
        r.valY,
        zeroY(),
        r.bar.value < 0 ? 'short' : 'kept'
      )
    )
  )

  /** Takes a bar in hand, and its strings answer. */
  const hold = (index: number) => {
    if (activeIndex() !== index) pluckStrings(svgRef, strings(), index)
    setActiveIndex(index)
  }

  onFirstSeen(
    () => svgRef,
    () => {
      if (props.animateDraw !== false) drawStrings(svgRef)
    }
  )

  const activeBar = () => {
    const idx = activeIndex()
    if (idx === null) return null
    return barRects()[idx] ?? null
  }

  const handleBarKeyDown = (e: KeyboardEvent, index: number) => {
    const count = props.bars.length
    if (count === 0) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      e.stopPropagation()
      let next = index
      if (e.key === 'ArrowRight') next = Math.min(count - 1, index + 1)
      else if (e.key === 'ArrowLeft') next = Math.max(0, index - 1)
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = count - 1
      setFocusIndex(next)
      hold(next)
      barRefs[next]?.focus()
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const bar = props.bars[index]
      if (bar) props.onBarTrace?.(bar, index)
    }
  }

  const xLabelStride = () => {
    const n = props.bars.length
    if (n <= 1) return 1
    if (slot() >= 36 && n <= 12) return 1
    return Math.max(1, Math.ceil(36 / Math.max(1, slot())))
  }

  return (
    <ChartFrame
      ref={(el) => {
        frameRef = el
      }}
      sentence={props.sentence}
      testId={props.testId}
    >
      <svg
        ref={svgRef}
        class={`${styles.svg} ${toneClass()}`}
        viewBox={`0 0 ${viewW()} ${viewH()}`}
        role="img"
        aria-label={props.sentence}
        onMouseLeave={() => {
          setActiveIndex(null)
        }}
      >
        <For each={scale().ticks}>
          {(tick) => {
            const y = () => scaleY(tick, scale().min, scale().max, pad.top, plotBottom())
            return (
              <g>
                <line
                  x1={pad.left}
                  x2={pad.left + plotW()}
                  y1={y()}
                  y2={y()}
                  class={tick === 0 ? styles.zeroLine : styles.gridLine}
                />
                <text
                  x={pad.left - 8}
                  y={y() + 4}
                  text-anchor="end"
                  class={styles.axisText}
                  data-test-id="svg-chart-y-tick"
                >
                  {formatAxisAmount(tick)}
                </text>
              </g>
            )
          }}
        </For>

        <ChartStrings strings={strings()} active={activeIndex() ?? highlightIdx()} />

        <For each={barRects()}>
          {(r) => {
            const isHighlighted = () => r.index === highlightIdx()
            const isActive = () => activeIndex() === r.index
            const isTabStop = () =>
              focusIndex() === r.index ||
              (focusIndex() >= props.bars.length && r.index === props.bars.length - 1)
            return (
              <g
                ref={(el) => {
                  barRefs[r.index] = el
                }}
                class={styles.barGroup}
                role="button"
                tabIndex={isTabStop() ? 0 : -1}
                aria-label={`${r.bar.tooltipTitle ?? r.bar.label}: ${formatAxisAmount(r.bar.value)}`}
                data-test-id={`svg-bar-${r.index}`}
                onMouseEnter={() => {
                  hold(r.index)
                }}
                onFocus={() => {
                  setFocusIndex(r.index)
                  hold(r.index)
                }}
                onBlur={() => {
                  setActiveIndex((cur) => (cur === r.index ? null : cur))
                }}
                onClick={() => {
                  if (longPress.consumeFired()) return
                  props.onBarTrace?.(r.bar, r.index)
                }}
                onContextMenu={(e) => {
                  if (!props.onBarTrace) return
                  e.preventDefault()
                  longPress.cancel()
                  props.onBarTrace(r.bar, r.index)
                }}
                onPointerDown={(e) => {
                  if (props.onBarTrace) longPress.start(e, { bar: r.bar, index: r.index })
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
                on:keydown={(e) => {
                  handleBarKeyDown(e, r.index)
                }}
              >
                <rect
                  x={r.cx - slot() / 2}
                  y={pad.top}
                  width={slot()}
                  height={plotBottom() - pad.top}
                  class={styles.barHit}
                />
                <Show when={r.bar.value !== 0}>
                  <line
                    x1={r.x - capPast(r.width)}
                    x2={r.x + r.width + capPast(r.width)}
                    y1={r.valY}
                    y2={r.valY}
                    class={styles.barCap}
                    classList={{ [styles.barCapOn]: isHighlighted() || isActive() }}
                    data-string-after=""
                  />
                </Show>
                <Show when={isHighlighted()}>
                  <text
                    x={r.cx}
                    y={r.bar.value >= 0 ? Math.max(14, r.y - 6) : r.y + r.height + 14}
                    text-anchor="middle"
                    class={styles.endLabel}
                    data-string-after=""
                    data-test-id="svg-bar-end-label"
                  >
                    {formatAxisAmount(r.bar.value)}
                  </text>
                </Show>
                <Show
                  when={(() => {
                    const lastIdx = props.bars.length - 1
                    const stride = xLabelStride()
                    if (r.index === lastIdx) return true
                    if (r.index % stride !== 0) return false
                    return lastIdx - r.index >= stride
                  })()}
                >
                  <text x={r.cx} y={viewH() - 6} text-anchor="middle" class={styles.axisText}>
                    {r.bar.label}
                  </text>
                </Show>
              </g>
            )
          }}
        </For>
      </svg>

      <ChartTooltip
        visible={activeBar() !== null}
        xPercent={activeBar() ? (activeBar()!.cx / viewW()) * 100 : 50}
        yPercent={activeBar() ? (activeBar()!.y / viewH()) * 100 : 20}
        title={activeBar()?.bar.tooltipTitle ?? activeBar()?.bar.label ?? ''}
        entries={
          activeBar()
            ? [{ label: props.seriesLabel, amount: activeBar()!.bar.value, tone: tooltipTone() }]
            : []
        }
      />
    </ChartFrame>
  )
}
