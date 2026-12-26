/**
 * The cash flow chart on Analytics (Flow & Heatmap): where the period's money came from and where
 * it went (shared/cashFlow.ts adds the two sides up; cashFlowLayout.ts draws them).
 *
 * At FLOW_MIN_WIDTH and up it draws sources, the period's total and categories with ribbons
 * between them, at the width it is shown at and as tall as it needs. Narrower, as on a phone, it
 * shows two ranked lists with bars instead: the drawing used to be 920 units wide in a 336 px card,
 * with only its first column in view and its text at 8.6 px.
 *
 * Either way each row is a button: a source or a category opens its entries for the days the
 * figures count (the page's onOpen), "N more" opens the rows it folds, and the drawing's rows sit
 * in two lists, so a screen reader reads both forms as lists.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  Show,
} from 'solid-js'
import { cashFlowSides } from '../../../../shared/cashFlow'
import { formatPercent } from '../../../../shared/i18n/format'
import ChartFrame from '../../components/charts/ChartFrame'
import { keyedRows } from '../../core/keyedRows'
import { ANALYTICS } from './analytics.messages'
import styles from './CashFlowChart.module.css'
import { cashFlowLayout, FLOW_MIN_WIDTH } from './cashFlowLayout'
import type { CashFlowReply, FlowItem } from '../../../../shared/cashFlow'

export type FlowSide = 'left' | 'right'

export interface CashFlowChartProps {
  reply: CashFlowReply
  /** The period, for the chart's name: "November 2026". */
  periodText: string
  /** An amount in cents, as the chart writes it. */
  money: (cents: number) => string
  /** Middle bar's label: "Income €4,000", or "Spending €3,000" when income is the smaller. */
  middleLabel: string
  onOpen: (item: FlowItem, side: FlowSide) => void
  /** The width to lay out at before the card is measured (and where nothing is measured). */
  fallbackWidth?: number
}

function Chevron() {
  return (
    <svg
      class={styles.chevron}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

export default function CashFlowChart(props: CashFlowChartProps) {
  const [width, setWidth] = createSignal(props.fallbackWidth ?? 920)
  const [openLeft, setOpenLeft] = createSignal(false)
  const [openRight, setOpenRight] = createSignal(false)
  const uid = createUniqueId()
  let root: HTMLDivElement | undefined

  const measure = (el: HTMLDivElement) => {
    root = el
    if (typeof ResizeObserver === 'undefined') return
    const read = () => {
      const w = Math.floor(el.getBoundingClientRect().width)
      if (w > 0 && w !== width()) setWidth(w)
    }
    const ro = new ResizeObserver(read)
    ro.observe(el)
    onCleanup(() => {
      ro.disconnect()
    })
    read()
  }

  // Another period, another set of rows: start folded again.
  createEffect(
    on(
      () => props.periodText,
      () => {
        setOpenLeft(false)
        setOpenRight(false)
      },
      { defer: true }
    )
  )

  const sides = createMemo(() =>
    cashFlowSides(props.reply, { openLeft: openLeft(), openRight: openRight() })
  )
  const drawn = () => width() >= FLOW_MIN_WIDTH
  const layout = createMemo(() =>
    drawn()
      ? cashFlowLayout(sides(), {
          width: width(),
          money: props.money,
          middleLabel: props.middleLabel,
        })
      : null
  )
  const isOpen = (side: FlowSide) => (side === 'left' ? openLeft() : openRight())
  const setOpen = (side: FlowSide, open: boolean) => {
    if (side === 'left') setOpenLeft(open)
    else setOpenRight(open)
  }

  /** Moves focus to a row once it is drawn, so a keyboard keeps its place after a fold opens. */
  const focusRow = (side: FlowSide, key: string) => {
    queueMicrotask(() => {
      const el = root?.querySelector<HTMLElement | SVGElement>(
        `[data-flow-side="${side}"][data-flow-key="${key.replace(/["\\]/g, '\\$&')}"]`
      )
      el?.focus()
    })
  }

  const press = (item: FlowItem, side: FlowSide) => {
    if (item.kind === 'more') {
      setOpen(side, true)
      const first = item.folded?.[0]
      if (first) focusRow(side, first.key)
      return
    }
    props.onOpen(item, side)
  }
  const fold = (side: FlowSide) => {
    setOpen(side, false)
    focusRow(side, 'more')
  }

  const pct = (item: FlowItem) => formatPercent(Math.round(item.share * 100))
  const spoken = (item: FlowItem) =>
    (item.kind === 'more' ? ANALYTICS.flowFolded : ANALYTICS.flowRow)({
      name: item.name,
      amount: props.money(item.cents),
      share: pct(item),
    })

  const rowClass = (item: FlowItem) =>
    item.kind === 'kept'
      ? styles.kept
      : item.kind === 'savings'
        ? styles.savings
        : item.kind === 'more'
          ? styles.more
          : ''

  const FewerButtons = () => (
    <For each={(['left', 'right'] as const).filter((s) => isOpen(s))}>
      {(side) => (
        <button
          type="button"
          class={styles.fewer}
          aria-expanded="true"
          data-test-id={`analytics-flow-fewer-${side}`}
          onClick={() => {
            fold(side)
          }}
        >
          {ANALYTICS.flowFewer(side)}
        </button>
      )}
    </For>
  )

  return (
    <div ref={measure} class={styles.root}>
      <Show
        when={layout()}
        fallback={
          <div class={styles.lists} data-test-id="analytics-flow-lists">
            <For each={['left', 'right'] as const}>
              {(side) => {
                const rows = keyedRows(
                  () => sides()[side],
                  (item) => item.key
                )
                return (
                  <section class={styles.list} aria-labelledby={`${uid}-${side}`}>
                    <h3 id={`${uid}-${side}`} class={styles.listTitle}>
                      {ANALYTICS.flowSide(side)}
                    </h3>
                    <ul class={styles.rows} aria-labelledby={`${uid}-${side}`}>
                      <For each={rows.keys()}>
                        {(key) => {
                          const item = rows.row(key)
                          return (
                            <li>
                              <button
                                type="button"
                                class={`${styles.row} ${rowClass(item())}`}
                                aria-label={spoken(item())}
                                aria-expanded={item().kind === 'more' ? false : undefined}
                                data-flow-side={side}
                                data-flow-key={item().key}
                                data-test-id={`analytics-flow-row-${side}-${item().key}`}
                                onClick={() => {
                                  press(item(), side)
                                }}
                              >
                                <span class={styles.rowHead}>
                                  <span class={styles.rowName}>{item().name}</span>
                                  <span class={styles.rowAmount}>
                                    {props.money(item().cents)}
                                    <Show when={item().kind === 'more'}>
                                      <Chevron />
                                    </Show>
                                  </span>
                                </span>
                                <span class={styles.track} aria-hidden="true">
                                  <span
                                    class={styles.fill}
                                    style={{
                                      width: `${Math.max(1, item().share * 100).toFixed(1)}%`,
                                    }}
                                  />
                                </span>
                              </button>
                            </li>
                          )
                        }}
                      </For>
                    </ul>
                    <Show when={isOpen(side)}>
                      <button
                        type="button"
                        class={styles.fewer}
                        aria-expanded="true"
                        data-test-id={`analytics-flow-fewer-${side}`}
                        onClick={() => {
                          fold(side)
                        }}
                      >
                        {ANALYTICS.flowFewer(side)}
                      </button>
                    </Show>
                  </section>
                )
              }}
            </For>
          </div>
        }
      >
        {(l) => (
          <>
            <ChartFrame
              sentence={ANALYTICS.flowChart({ period: props.periodText })}
              testId="analytics-flow-svg"
            >
              <svg
                class={styles.svg}
                width={l().W}
                height={l().H}
                viewBox={`0 0 ${l().W} ${l().H}`}
                data-test-id="analytics-flow-drawing"
              >
                <For each={['left', 'right'] as const}>
                  {(side) => {
                    const nodes = keyedRows(
                      () => l().nodes.filter((n) => n.side === side),
                      (node) => node.item.key
                    )
                    return (
                      <g role="list" aria-label={ANALYTICS.flowSide(side)}>
                        <For each={nodes.keys()}>
                          {(key) => {
                            const node = nodes.row(key)
                            return (
                              <g role="listitem">
                                <g
                                  role="button"
                                  tabIndex={0}
                                  class={`${styles.item} ${rowClass(node().item)}`}
                                  aria-label={spoken(node().item)}
                                  aria-expanded={node().item.kind === 'more' ? 'false' : undefined}
                                  data-flow-side={side}
                                  data-flow-key={node().item.key}
                                  data-test-id={`analytics-flow-node-${side}-${node().item.key}`}
                                  onClick={() => {
                                    press(node().item, side)
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      press(node().item, side)
                                    }
                                  }}
                                >
                                  <path d={node().ribbon} class={styles.ribbon} />
                                  <rect
                                    x={node().x}
                                    y={node().y}
                                    width={l().nodeW}
                                    height={node().h}
                                    rx={3}
                                    class={styles.node}
                                  />
                                  <text
                                    x={node().labelX}
                                    y={node().nameY}
                                    text-anchor={node().anchor}
                                    class={styles.name}
                                  >
                                    {node().label}
                                  </text>
                                  <text
                                    x={node().labelX}
                                    y={node().amountY}
                                    text-anchor={node().anchor}
                                    class={styles.amount}
                                  >
                                    {node().amountText}
                                  </text>
                                </g>
                              </g>
                            )
                          }}
                        </For>
                      </g>
                    )
                  }}
                </For>
                <g aria-hidden="true">
                  <rect
                    x={l().midX}
                    y={l().midY}
                    width={l().nodeW}
                    height={l().midH}
                    rx={3}
                    class={styles.middle}
                  />
                  <text
                    x={l().midX + l().nodeW / 2}
                    y={l().midLabelY}
                    text-anchor="middle"
                    class={styles.middleLabel}
                  >
                    {l().midLabel}
                  </text>
                </g>
              </svg>
            </ChartFrame>
            <Show when={openLeft() || openRight()}>
              <div class={styles.fewerRow}>
                <FewerButtons />
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  )
}
