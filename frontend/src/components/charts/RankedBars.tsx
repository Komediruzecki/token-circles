import { For, Show } from 'solid-js'
import ChartFrame from './ChartFrame'
import { CHARTS } from './charts.messages'
import styles from './charts.module.css'
import { formatTooltipAmount } from './scales'
import type { JSX } from 'solid-js'

export interface RankedBarItem {
  id: string | number
  label: string
  amount: number
  /** Optional budget/target cap; when present, bar width is amount / limit (capped at 100%). */
  limit?: number
  icon?: JSX.Element
}

export interface RankedBarsProps {
  /** One-sentence description used as the chart's accessible name. */
  sentence: string
  items: readonly RankedBarItem[]
  /** Optional shared vertical guide line position in percent (0..100), e.g. today's pace in a month. */
  guidePercent?: number
  guideLabel?: string
  testId?: string
  onItemTrace?: (item: RankedBarItem) => void
}

export default function RankedBars(props: RankedBarsProps) {
  const maxAmount = () =>
    Math.max(1, ...props.items.map((item) => Math.max(item.amount, item.limit ?? 0)))

  const fillPercent = (item: RankedBarItem): number => {
    if (item.limit && item.limit > 0) {
      return Math.min(100, Math.max(0, (item.amount / item.limit) * 100))
    }
    return Math.min(100, Math.max(0, (item.amount / maxAmount()) * 100))
  }

  return (
    <ChartFrame sentence={props.sentence} testId={props.testId}>
      <Show when={props.guideLabel && props.guidePercent !== undefined}>
        <div class={styles.rankedGuideLabel}>{props.guideLabel}</div>
      </Show>
      <div class={styles.rankedList}>
        <For each={props.items}>
          {(item) => {
            const over = () =>
              item.limit !== undefined && item.limit > 0 && item.amount > item.limit
                ? item.amount - item.limit
                : 0
            return (
              <button
                type="button"
                class={styles.rankedRow}
                data-test-id={`ranked-bar-${item.id}`}
                onClick={() => {
                  props.onItemTrace?.(item)
                }}
              >
                <div class={styles.rankedHead}>
                  <span class={styles.rankedName}>
                    <Show when={item.icon}>{item.icon}</Show>
                    <span class={styles.rankedNameText} data-test-id="ranked-name">
                      {item.label}
                    </span>
                  </span>
                  <span class={styles.rankedAmount}>
                    {formatTooltipAmount(item.amount)}
                    <Show when={item.limit !== undefined && item.limit > 0}>
                      <span class={styles.rankedSubAmount}>
                        {CHARTS.ofLimit({ limit: formatTooltipAmount(item.limit!) })}
                      </span>
                    </Show>
                    <Show when={over() > 0}>
                      <span class={styles.rankedOver}>
                        {CHARTS.over({ amount: formatTooltipAmount(over()) })}
                      </span>
                    </Show>
                  </span>
                </div>
                <div class={styles.rankedGuideWrap}>
                  <div class={styles.rankedTrack}>
                    <div
                      class={styles.rankedFill}
                      style={{ width: `${fillPercent(item).toFixed(1)}%` }}
                    />
                  </div>
                  <Show when={props.guidePercent !== undefined}>
                    <span
                      class={styles.rankedGuideLine}
                      style={{ left: `${Math.max(0, Math.min(100, props.guidePercent!))}%` }}
                      aria-hidden="true"
                      data-test-id="ranked-bar-guide"
                    />
                  </Show>
                </div>
              </button>
            )
          }}
        </For>
      </div>
    </ChartFrame>
  )
}
