import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { formatCurrency, formatWholeCurrency } from '../../core/api'
import { createLongPressController } from '../../utils/useTraceTrigger'
import ChartFrame from './ChartFrame'
import styles from './charts.module.css'
import ChartTooltip from './ChartTooltip'
import { layoutLabels, textWidth } from './labelLayout'
import { formatAxisAmount, niceScale, scaleX, scaleY } from './scales'
import type { TooltipEntry } from './ChartTooltip'
import type { LabelRequest } from './labelLayout'

export interface LinePoint {
  label: string
  value: number
  /** Optional full label for tooltips (defaults to `label`). */
  tooltipTitle?: string
}

export interface SecondaryLineSeries {
  label: string
  values: readonly number[]
}

export interface LineChartProps {
  /** One-sentence description used as the chart's accessible name. */
  sentence: string
  seriesLabel: string
  points: readonly LinePoint[]
  secondary?: SecondaryLineSeries
  /** Include zero in the y-axis domain (required to enable area fill). */
  includeZero?: boolean
  /** Fill under the primary line; ignored unless the computed axis starts at zero. */
  fillArea?: boolean
  /** Animate line stroke once on mount (honours prefers-reduced-motion). */
  animateDraw?: boolean
  height?: number
  testId?: string
  onPointTrace?: (point: LinePoint, index: number) => void
  /**
   * The currency the values are in, for a series that is not in the app's own: a balance with
   * someone in dollars. Left out, amounts are written in the app's currency.
   */
  currency?: string
}

const DEFAULT_VIEW_W = 640

export default function LineChart(props: LineChartProps) {
  let frameRef: HTMLDivElement | undefined
  const [viewW, setViewW] = createSignal(DEFAULT_VIEW_W)
  const viewH = () => props.height ?? 220
  const pad = { top: 24, right: 80, bottom: 28, left: 66 }
  const plotW = () => Math.max(120, viewW() - pad.left - pad.right)
  /** Whole amounts on the axis, the points' names and the end label. */
  const axisAmount = (value: number) =>
    props.currency ? formatWholeCurrency(value, props.currency) : formatAxisAmount(value)
  /** The tooltip's full amount, in the series' currency when it has one of its own. */
  const tooltipEntry = (label: string, amount: number): TooltipEntry =>
    props.currency ? { label, value: formatCurrency(amount, props.currency) } : { label, amount }

  onMount(() => {
    const syncWidth = () => {
      const w = frameRef?.getBoundingClientRect().width ?? 0
      // Floored, and allowed down to phone widths: the drawing is never wider than its frame, so
      // 12-unit text never draws under 12 px.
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
  const pointRefs: SVGGElement[] = []

  const longPress = createLongPressController<{ point: LinePoint; index: number }>(
    ({ point, index }) => {
      props.onPointTrace?.(point, index)
    }
  )

  const scale = createMemo(() => {
    const allValues = [
      ...props.points.map((p) => p.value),
      ...(props.secondary ? props.secondary.values : []),
    ]
    return niceScale(allValues, { includeZero: props.includeZero ?? false, targetTicks: 4 })
  })

  const plotBottom = () => viewH() - pad.bottom

  const primaryCoords = createMemo(() => {
    const s = scale()
    const pts = props.points
    const rightX = pad.left + plotW()
    return pts.map((p, i) => ({
      x: scaleX(i, pts.length, pad.left, rightX),
      y: scaleY(p.value, s.min, s.max, pad.top, plotBottom()),
      point: p,
      index: i,
    }))
  })

  const primaryPath = createMemo(() => {
    const coords = primaryCoords()
    if (coords.length === 0) return ''
    return coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ')
  })

  const areaPath = createMemo(() => {
    if (!props.fillArea || !scale().zeroBased) return ''
    const coords = primaryCoords()
    if (coords.length < 2) return ''
    const baseY = scaleY(0, scale().min, scale().max, pad.top, plotBottom())
    const first = coords[0]!
    const last = coords[coords.length - 1]!
    return `${primaryPath()} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`
  })

  const secondaryCoords = createMemo(() => {
    const sec = props.secondary
    if (!sec || sec.values.length === 0) return []
    const s = scale()
    const rightX = pad.left + plotW()
    return sec.values.map((v, i) => ({
      x: scaleX(i, sec.values.length, pad.left, rightX),
      y: scaleY(v, s.min, s.max, pad.top, plotBottom()),
      value: v,
    }))
  })

  const secondaryPath = createMemo(() => {
    const coords = secondaryCoords()
    if (coords.length === 0) return ''
    return coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ')
  })

  const activeCoord = () => {
    const idx = activeIndex()
    if (idx === null) return null
    return primaryCoords()[idx] ?? null
  }

  const tooltipEntries = (): TooltipEntry[] => {
    const active = activeCoord()
    if (!active) return []
    const entries: TooltipEntry[] = [tooltipEntry(props.seriesLabel, active.point.value)]
    const sec = props.secondary
    if (sec && sec.values[active.index] !== undefined) {
      entries.push(tooltipEntry(sec.label, sec.values[active.index]!))
    }
    return entries
  }

  const handlePointKeyDown = (e: KeyboardEvent, index: number) => {
    const count = props.points.length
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
      setActiveIndex(next)
      pointRefs[next]?.focus()
      return
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const pt = props.points[index]
      if (pt) props.onPointTrace?.(pt, index)
    }
  }

  const xLabelStride = () => {
    const n = props.points.length
    if (n <= 1) return 1
    const stepPx = plotW() / Math.max(1, n - 1)
    if (stepPx >= 52 && n <= 12) return 1
    return Math.max(2, Math.ceil(52 / Math.max(1, stepPx)))
  }

  const lastPrimary = () => {
    const coords = primaryCoords()
    return coords.length > 0 ? coords[coords.length - 1] : null
  }

  const lastSecondary = () => {
    const coords = secondaryCoords()
    return coords.length > 0 ? coords[coords.length - 1] : null
  }

  /**
   * The primary end value and the secondary line's name, placed so neither covers the other or
   * the end of a line (labelLayout.ts). Two lines that finish together stack them.
   */
  const endLabels = createMemo(() => {
    const p = lastPrimary()
    const sec = props.secondary ? lastSecondary() : null
    const requests: LabelRequest[] = []
    const obstacles: Array<{ x: number; y: number; w: number; h: number }> = []
    const primaryText = p ? axisAmount(p.point.value) : ''
    const secondaryText = props.secondary?.label ?? ''
    const near = (id: string, x: number, y: number, w: number, priority: number): LabelRequest => ({
      id,
      w,
      h: 14,
      priority,
      anchor: { x, y },
      candidates: [
        { x: x + 8, y: y - 7 },
        { x: x + 8, y: y - 20 },
        { x: x + 8, y: y + 6 },
      ],
      slide: { step: 3, max: 60 },
    })
    if (p) {
      obstacles.push({ x: p.x - 4, y: p.y - 4, w: 8, h: 8 })
      requests.push(near('primary', p.x, p.y, textWidth(primaryText, 12, 600), 2))
    }
    if (sec) requests.push(near('secondary', sec.x, sec.y, textWidth(secondaryText), 1))
    const { placed } = layoutLabels(requests, {
      bounds: { x: pad.left, y: 0, w: viewW() - pad.left, h: plotBottom() + 4 },
      obstacles,
      gap: 2,
    })
    const at = (id: string) => placed.find((r) => r.id === id) ?? null
    return { primary: at('primary'), secondary: at('secondary'), primaryText, secondaryText }
  })

  return (
    <ChartFrame
      ref={(el) => {
        frameRef = el
      }}
      sentence={props.sentence}
      testId={props.testId}
    >
      <svg
        class={styles.svg}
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
                  class={tick === 0 && scale().min < 0 ? styles.zeroLine : styles.gridLine}
                />
                <text
                  x={pad.left - 8}
                  y={y() + 4}
                  text-anchor="end"
                  class={styles.axisText}
                  data-test-id="svg-chart-y-tick"
                >
                  {axisAmount(tick)}
                </text>
              </g>
            )
          }}
        </For>

        <Show when={areaPath()}>
          <path d={areaPath()} class={styles.lineArea} data-test-id="svg-line-area" />
        </Show>

        <Show when={secondaryPath()}>
          <path d={secondaryPath()} class={styles.lineSecondary} />
        </Show>

        <Show when={primaryPath()}>
          <path
            d={primaryPath()}
            pathLength={1}
            class={styles.linePrimary}
            classList={{ [styles.lineDraw]: Boolean(props.animateDraw) }}
            data-test-id="svg-line-path"
          />
        </Show>

        <For each={primaryCoords()}>
          {(c, idx) => {
            const showXLabel = () => {
              const lastIdx = props.points.length - 1
              const stride = xLabelStride()
              if (idx() === lastIdx) return true
              if (idx() % stride !== 0) return false
              return lastIdx - idx() >= stride
            }
            const isActive = () => activeIndex() === c.index
            const isTabStop = () =>
              focusIndex() === c.index ||
              (focusIndex() >= props.points.length && c.index === props.points.length - 1)
            return (
              <>
                <Show when={showXLabel()}>
                  <text x={c.x} y={viewH() - 6} text-anchor="middle" class={styles.axisText}>
                    {c.point.label}
                  </text>
                </Show>
                <g
                  ref={(el) => {
                    pointRefs[c.index] = el
                  }}
                  class={styles.pointGroup}
                  role="button"
                  tabIndex={isTabStop() ? 0 : -1}
                  aria-label={`${c.point.tooltipTitle ?? c.point.label}: ${axisAmount(c.point.value)}`}
                  data-test-id={`svg-line-point-${c.index}`}
                  onMouseEnter={() => {
                    setActiveIndex(c.index)
                  }}
                  onFocus={() => {
                    setFocusIndex(c.index)
                    setActiveIndex(c.index)
                  }}
                  onBlur={() => {
                    setActiveIndex((cur) => (cur === c.index ? null : cur))
                  }}
                  onClick={() => {
                    if (longPress.consumeFired()) return
                    props.onPointTrace?.(c.point, c.index)
                  }}
                  onContextMenu={(e) => {
                    if (!props.onPointTrace) return
                    e.preventDefault()
                    longPress.cancel()
                    props.onPointTrace(c.point, c.index)
                  }}
                  onPointerDown={(e) => {
                    if (props.onPointTrace) longPress.start(e, { point: c.point, index: c.index })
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
                    handlePointKeyDown(e, c.index)
                  }}
                >
                  <circle cx={c.x} cy={c.y} r={14} class={styles.pointHit} />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isActive() || c.index === props.points.length - 1 ? 4 : 2.5}
                    class={isActive() ? styles.pointDotActive : styles.pointDot}
                  />
                </g>
              </>
            )
          }}
        </For>

        <Show when={endLabels().primary}>
          {(box) => (
            <text
              x={box().x}
              y={box().y + 11}
              text-anchor="start"
              class={
                props.animateDraw ? `${styles.endLabel} ${styles.endLabelFade}` : styles.endLabel
              }
              data-test-id="svg-line-end-label"
              data-chart-label="end"
            >
              {endLabels().primaryText}
            </text>
          )}
        </Show>

        <Show when={endLabels().secondary}>
          {(box) => (
            <text
              x={box().x}
              y={box().y + 11}
              text-anchor="start"
              class={styles.secondaryLabel}
              data-chart-label="secondary"
            >
              {endLabels().secondaryText}
            </text>
          )}
        </Show>
      </svg>

      <ChartTooltip
        visible={activeCoord() !== null}
        xPercent={activeCoord() ? (activeCoord()!.x / viewW()) * 100 : 50}
        yPercent={activeCoord() ? (activeCoord()!.y / viewH()) * 100 : 20}
        title={activeCoord()?.point.tooltipTitle ?? activeCoord()?.point.label ?? ''}
        entries={tooltipEntries()}
      />
    </ChartFrame>
  )
}
