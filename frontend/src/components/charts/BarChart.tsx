import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { createLongPressController } from '../../utils/useTraceTrigger'
import ChartFrame from './ChartFrame'
import styles from './charts.module.css'
import ChartTooltip from './ChartTooltip'
import { formatAxisAmount, niceScale, scaleY } from './scales'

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
  /** Animate bar unmask from baseline once on mount (honours prefers-reduced-motion). */
  animateDraw?: boolean
  height?: number
  testId?: string
  onBarTrace?: (bar: BarDatum, index: number) => void
  /** Prototype: each bar as a stack of struck coins in the look's metal, poured in month by month. */
  coins?: boolean
}

/** Prototype: a stack of coins seen a little from above, from the baseline up to the bar's top. */
function CoinStack(p: { x: number; y: number; w: number; base: number; gid: string }) {
  const pitch = () => Math.max(3, Math.round(p.w * 0.17))
  const ry = () => Math.max(2, p.w * 0.2)
  const n = () => Math.max(1, Math.round((p.base - p.y) / pitch()))
  const top = () => p.base - n() * pitch()
  const rx = () => p.w / 2
  const cx = () => p.x + p.w / 2
  // The body: down the left side, the bottom coin's front edge, up the right, the top coin's front.
  const body = () =>
    `M${p.x},${top()} L${p.x},${p.base} A${rx()},${ry()} 0 0 0 ${p.x + p.w},${p.base} ` +
    `L${p.x + p.w},${top()} A${rx()},${ry()} 0 0 1 ${p.x},${top()} Z`
  // Where one coin sits on the next: the front half of each coin's lower rim.
  const seams = () => {
    let d = ''
    for (let k = 1; k < n(); k++) {
      const y = p.base - k * pitch()
      d += `M${p.x},${y} A${rx()},${ry()} 0 0 0 ${p.x + p.w},${y} `
    }
    return d
  }
  return (
    <g class={styles.stack} data-stack="">
      <ellipse
        cx={cx()}
        cy={p.base + 1}
        rx={rx() * 1.3}
        ry={ry() * 1.1}
        fill={`url(#${p.gid}-shadow)`}
      />
      <path d={body()} fill={`url(#${p.gid}-side)`} />
      <path d={seams()} class={styles.stackSeam} />
      <g class={styles.stackTop} data-stack-top="">
        <ellipse cx={cx()} cy={top()} rx={rx()} ry={ry()} fill={`url(#${p.gid}-face)`} />
        <ellipse cx={cx()} cy={top()} rx={rx() * 0.72} ry={ry() * 0.72} class={styles.stackRing} />
      </g>
    </g>
  )
}

const DEFAULT_VIEW_W = 640

export default function BarChart(props: BarChartProps) {
  let frameRef: HTMLDivElement | undefined
  const [viewW, setViewW] = createSignal(DEFAULT_VIEW_W)
  const gid = `coins-${createUniqueId()}`
  let svgRef: SVGSVGElement | undefined
  // Prototype: the stacks pour in, month by month, within 0.9 s: when the chart first has its
  // bars, and on every replay from the look switcher.
  const pour = () => {
    if (!props.coins || !svgRef) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const stacks = [...svgRef.querySelectorAll<SVGGElement>('[data-stack]')]
    stacks.forEach((g, i) => {
      const delay = 60 + i * 38
      g.animate(
        [{ clipPath: 'inset(100% -2px 0 -2px)' }, { clipPath: 'inset(-40% -2px 0 -2px)' }],
        {
          duration: 420,
          delay,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          fill: 'backwards',
        }
      )
      g.querySelector('[data-stack-top]')?.animate(
        [
          { transform: 'translateY(-14px)', opacity: 0 },
          { transform: 'translateY(0)', opacity: 1 },
        ],
        {
          duration: 300,
          delay: delay + 200,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          fill: 'backwards',
        }
      )
    })
  }
  let poured = false
  createEffect(() => {
    if (!props.coins || poured || props.bars.length === 0) return
    poured = true
    requestAnimationFrame(pour)
  })
  onMount(() => {
    window.addEventListener('tc:replay', pour)
    onCleanup(() => {
      window.removeEventListener('tc:replay', pour)
    })
  })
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

  const toneClass = () => {
    const tone = props.tone ?? 'ink'
    if (tone === 'income') return styles.barIncome
    if (tone === 'expense') return styles.barExpense
    if (tone === 'primary') return styles.barPrimary
    return styles.barInk
  }

  const tooltipTone = (): 'default' | 'positive' | 'negative' => {
    if (props.tone === 'income') return 'positive'
    if (props.tone === 'expense') return 'negative'
    return 'default'
  }

  const barRects = createMemo(() => {
    const list = props.bars
    const count = Math.max(1, list.length)
    const slot = plotW() / count
    const barW = Math.max(10, Math.min(34, slot * 0.56))
    const s = scale()
    const baseY = zeroY()
    return list.map((bar, i) => {
      const cx = pad.left + slot * i + slot / 2
      const valY = scaleY(bar.value, s.min, s.max, pad.top, plotBottom())
      const top = Math.min(baseY, valY)
      const h = Math.max(2, Math.abs(valY - baseY))
      return {
        bar,
        index: i,
        cx,
        x: cx - barW / 2,
        y: top,
        width: barW,
        height: h,
      }
    })
  })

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
      setActiveIndex(next)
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
    const slot = plotW() / n
    if (slot >= 36 && n <= 12) return 1
    return Math.max(1, Math.ceil(36 / Math.max(1, slot)))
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
        class={styles.svg}
        viewBox={`0 0 ${viewW()} ${viewH()}`}
        role="img"
        aria-label={props.sentence}
        onMouseLeave={() => {
          setActiveIndex(null)
        }}
      >
        <Show when={props.coins}>
          <defs>
            <linearGradient id={`${gid}-side`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" class={styles.stk0} />
              <stop offset="0.28" class={styles.stk1} />
              <stop offset="0.55" class={styles.stk2} />
              <stop offset="0.86" class={styles.stk3} />
              <stop offset="1" class={styles.stk4} />
            </linearGradient>
            <radialGradient id={`${gid}-shadow`}>
              <stop offset="0" stop-color="#000" stop-opacity="0.42" />
              <stop offset="1" stop-color="#000" stop-opacity="0" />
            </radialGradient>
            <radialGradient id={`${gid}-face`} cx="0.38" cy="0.32" r="0.8">
              <stop offset="0" class={styles.face0} />
              <stop offset="0.55" class={styles.face1} />
              <stop offset="1" class={styles.face2} />
            </radialGradient>
          </defs>
        </Show>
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
                  setActiveIndex(r.index)
                }}
                onFocus={() => {
                  setFocusIndex(r.index)
                  setActiveIndex(r.index)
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
                <Show
                  when={props.coins && r.bar.value > 0}
                  fallback={
                    <rect
                      x={r.x}
                      y={r.y}
                      width={r.width}
                      height={r.height}
                      rx={4}
                      class={`${styles.barRect} ${toneClass()}`}
                      classList={{
                        [styles.barActive]: isHighlighted() || isActive(),
                        [styles.barMuted]: !isHighlighted() && !isActive(),
                        [styles.barDraw]: Boolean(props.animateDraw),
                      }}
                    />
                  }
                >
                  <g
                    class={styles.barRect}
                    classList={{
                      [styles.stackLit]: isHighlighted() || isActive(),
                      [styles.stackMuted]: !isHighlighted() && !isActive(),
                    }}
                  >
                    <CoinStack x={r.x} y={r.y} w={r.width} base={zeroY()} gid={gid} />
                  </g>
                </Show>
                <Show when={isHighlighted()}>
                  <text
                    x={r.cx}
                    y={r.bar.value >= 0 ? Math.max(14, r.y - 6) : r.y + r.height + 14}
                    text-anchor="middle"
                    class={styles.endLabel}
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
