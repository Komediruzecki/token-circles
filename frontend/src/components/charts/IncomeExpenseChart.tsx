/**
 * Income and expenses by month, as strings (stringLayout.ts): every string is as long as what came in,
 * its lit part is what was left, and a dashed one is what was missing. The figures of the month in hand
 * stand above it, each with the mark that is its part of the drawing, so the chart needs no legend and
 * nothing covers it. The pointer, a tap, the arrow keys or the month's own menu take another month.
 */
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { chartBoxClass, chartBoxFrameClass, createChartBox } from './chartBox'
import ChartFrame from './ChartFrame'
import { CHARTS } from './charts.messages'
import styles from './charts.module.css'
import ChartStrings from './ChartStrings'
import { textWidth } from './labelLayout'
import { formatAxisAmount, niceScale, scaleY } from './scales'
import { linePath, stringsOfTwo } from './stringLayout'
import { drawStrings, onFirstSeen, pluckStrings } from './stringMotion'
import type { JSX } from 'solid-js'

export interface IncomeExpenseMonth {
  /** Under the axis: "Aug", or "Aug 2025" where the year is not said elsewhere. */
  label: string
  /** In the month's menu and above the figures: "August 2026". */
  name: string
  income: number
  expense: number
  /** Money moved between accounts, where the page counts it: a dotted line. */
  transfer?: number
}

export interface IncomeExpenseChartProps {
  /** One-sentence description used as the chart's accessible name. */
  sentence: string
  months: readonly IncomeExpenseMonth[]
  /** The month in hand while the pointer is elsewhere, for a page that shows it elsewhere too. */
  selected?: number
  onSelect?: (index: number) => void
  /** What income less expenses is called on the page. */
  netName?: 'Kept' | 'Net'
  testId?: string
  selectTestId?: string
}

const PAD = { top: 14, bottom: 26, right: 8 }

const MARKS = {
  income: () => <path d="M1 7H15" class={styles.incomeLine} />,
  expense: () => <path d="M1 7H15" class={styles.expenseLine} />,
  transfer: () => <path d="M1 7H15" class={styles.transferLine} />,
  kept: () => <path d="M2 1V13M6 1V13M10 1V13M14 1V13" class={styles.markLit} />,
  short: () => (
    <path
      d="M2 1V13M6 1V13M10 1V13M14 1V13"
      class={`${styles.stringDashed} ${styles.stringShort}`}
    />
  ),
}

function Figure(props: {
  name: string
  amount: number
  mark: () => JSX.Element
  tone?: string
  testId?: string
}) {
  return (
    <div class={styles.readFigure}>
      <dt>
        <svg viewBox="0 0 16 14" width="16" height="14" aria-hidden="true">
          {props.mark()}
        </svg>
        {props.name}
      </dt>
      <dd class={`${styles.readAmount} ${props.tone ?? ''}`} data-test-id={props.testId}>
        {formatAxisAmount(props.amount)}
      </dd>
    </div>
  )
}

export default function IncomeExpenseChart(props: IncomeExpenseChartProps) {
  let svg: SVGSVGElement | undefined
  const box = createChartBox({ width: 620, height: 228 })
  const [pointed, setPointed] = createSignal<number | null>(null)
  const leftAs = () => props.netName ?? 'Kept'
  const last = () => props.months.length - 1
  /** The month taken here, until the months are others. */
  const [taken, setTaken] = createSignal<number | null>(null)
  /** The same months read again are the same: a memo, so that only other ones count as a change. */
  const which = createMemo(() => props.months.map((m) => m.name).join('|'))
  createEffect(
    on(
      which,
      () => {
        setPointed(null)
        setTaken(null)
      },
      { defer: true }
    )
  )
  const active = () =>
    Math.max(0, Math.min(last(), pointed() ?? props.selected ?? taken() ?? last()))
  const month = () => props.months[active()]

  const moved = createMemo(() => props.months.some((m) => m.transfer))
  const scale = createMemo(() =>
    niceScale(
      props.months.flatMap((m) => [m.income, m.expense, m.transfer ?? 0]),
      { includeZero: true, targetTicks: 4 }
    )
  )
  const plot = createMemo(() => {
    const amounts = scale().ticks.map((t) => textWidth(formatAxisAmount(t)))
    const left = Math.max(40, Math.ceil(Math.max(...amounts)) + 8)
    const step = (box.width() - left - PAD.right) / Math.max(1, props.months.length)
    const y = (v: number) => scaleY(v, scale().min, scale().max, PAD.top, box.height() - PAD.bottom)
    return { left, step, y, x: (i: number) => left + step * (i + 0.5) }
  })
  const lines = createMemo(() => {
    const { x, y } = plot()
    return {
      xs: props.months.map((_, i) => x(i)),
      income: props.months.map((m) => y(m.income)),
      expense: props.months.map((m) => y(m.expense)),
      transfer: moved() ? props.months.map((m) => y(m.transfer ?? 0)) : null,
    }
  })
  const strings = createMemo(() => {
    const { xs, income, expense } = lines()
    return stringsOfTwo(xs, income, expense, plot().y(0), box.narrow() ? 4.4 : 5.4)
  })

  /** Whole names where they fit, first letters for up to twelve on a phone, else every few months. */
  const names = createMemo(() => {
    const { step } = plot()
    const widest = Math.max(0, ...props.months.map((m) => textWidth(m.label, 12, 600)))
    if (widest + 6 <= step) return props.months.map((m) => m.label)
    if (props.months.length <= 12 && props.months.every((m) => !/\d/.test(m.label)))
      return props.months.map((m) => m.label.charAt(0))
    const every = Math.ceil((widest + 8) / step)
    return props.months.map((m, i) => ((last() - i) % every === 0 ? m.label : ''))
  })

  const pluck = (i: number) => {
    pluckStrings(svg, strings(), i)
  }
  const point = (i: number | null) => {
    if (i === pointed()) return
    const before = active()
    setPointed(i)
    if (active() !== before) pluck(active())
  }
  const take = (i: number) => {
    setPointed(null)
    setTaken(i)
    props.onSelect?.(i)
    pluck(i)
  }
  const under = (e: PointerEvent | MouseEvent) => {
    const at = svg!.getBoundingClientRect()
    const x = ((e.clientX - at.left) * box.width()) / Math.max(1, at.width)
    return Math.max(0, Math.min(last(), Math.floor((x - plot().left) / plot().step)))
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const to = {
      ArrowRight: active() + 1,
      ArrowUp: active() + 1,
      ArrowLeft: active() - 1,
      ArrowDown: active() - 1,
      Home: 0,
      End: last(),
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    e.stopPropagation()
    if (to >= 0 && to <= last()) take(to)
  }

  onFirstSeen(
    () => svg,
    () => {
      drawStrings(svg)
    }
  )

  const said = () => {
    const m = month()
    if (!m) return ''
    const figures = {
      month: m.name,
      income: formatAxisAmount(m.income),
      expenses: formatAxisAmount(m.expense),
      left: formatAxisAmount(m.income - m.expense),
    }
    return moved()
      ? CHARTS.saidWithTransfers(leftAs(), {
          ...figures,
          transfers: formatAxisAmount(m.transfer ?? 0),
        })
      : CHARTS.said(leftAs(), figures)
  }

  return (
    <>
      <div class={styles.read}>
        <select
          class={styles.readMonth}
          aria-label={CHARTS.inspectMonth}
          data-test-id={props.selectTestId}
          value={String(active())}
          onChange={(e) => {
            const i = Number(e.currentTarget.value)
            if (Number.isInteger(i) && i >= 0 && i <= last()) take(i)
          }}
        >
          <For each={props.months}>
            {(m, i) => (
              <option value={String(i())} selected={active() === i()}>
                {m.name}
              </option>
            )}
          </For>
        </select>
        <Show when={month()}>
          {(m) => (
            <dl class={styles.readFigures}>
              <Figure name={CHARTS.income} amount={m().income} mark={MARKS.income} />
              <Figure name={CHARTS.expenses} amount={m().expense} mark={MARKS.expense} />
              <Figure
                name={CHARTS.left(leftAs())}
                amount={m().income - m().expense}
                mark={m().income < m().expense ? MARKS.short : MARKS.kept}
                tone={m().income < m().expense ? styles.readShort : styles.readKept}
              />
              <Show when={moved()}>
                <Figure name={CHARTS.transfers} amount={m().transfer ?? 0} mark={MARKS.transfer} />
              </Show>
            </dl>
          )}
        </Show>
      </div>
      <div ref={box.ref} class={chartBoxClass}>
        <ChartFrame
          sentence={props.sentence}
          testId={props.testId}
          class={chartBoxFrameClass}
          style={box.frameStyle()}
        >
          <div
            class={styles.plot}
            role="slider"
            tabIndex={0}
            aria-label={CHARTS.month}
            aria-valuemin={1}
            aria-valuemax={props.months.length}
            aria-valuenow={active() + 1}
            aria-valuetext={said()}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') point(under(e))
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') point(null)
            }}
            onClick={(e) => {
              take(under(e))
            }}
            // Not delegated to the document, where the app's own arrow keys change the page's period.
            on:keydown={onKeyDown}
          >
            <svg
              ref={svg}
              viewBox={`0 0 ${box.width()} ${box.height()}`}
              role="img"
              aria-label={props.sentence}
            >
              <For each={scale().ticks}>
                {(tick) => (
                  <>
                    <line
                      x1={plot().left}
                      x2={box.width() - PAD.right}
                      y1={plot().y(tick)}
                      y2={plot().y(tick)}
                      class={tick === 0 ? styles.zeroLine : styles.gridLine}
                    />
                    <text
                      x={plot().left - 8}
                      y={plot().y(tick) + 4}
                      text-anchor="end"
                      class={styles.axisText}
                    >
                      {formatAxisAmount(tick)}
                    </text>
                  </>
                )}
              </For>
              <ChartStrings strings={strings()} active={active()} />
              <Show when={lines().transfer}>
                {(ys) => <path d={linePath(lines().xs, ys())} class={styles.transferLine} />}
              </Show>
              <path d={linePath(lines().xs, lines().expense)} class={styles.expenseLine} />
              <path
                d={linePath(lines().xs, lines().income)}
                class={styles.incomeLine}
                data-string-line=""
              />
              <Show when={month()}>
                <circle
                  r="4"
                  class={styles.expenseDot}
                  style={{
                    transform: `translate(${lines().xs[active()]}px, ${lines().expense[active()]}px)`,
                  }}
                  data-string-after=""
                />
                <circle
                  r="5"
                  class={styles.incomeDot}
                  style={{
                    transform: `translate(${lines().xs[active()]}px, ${lines().income[active()]}px)`,
                  }}
                  data-string-after=""
                />
              </Show>
              <For each={names()}>
                {(name, i) => (
                  <Show when={name}>
                    <text
                      x={plot().x(i())}
                      y={box.height() - 6}
                      text-anchor="middle"
                      class={styles.axisText}
                      classList={{ [styles.axisTextOn]: active() === i() }}
                    >
                      {name}
                    </text>
                  </Show>
                )}
              </For>
            </svg>
          </div>
        </ChartFrame>
      </div>
    </>
  )
}
