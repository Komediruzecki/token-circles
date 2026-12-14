import { For, Show } from 'solid-js'
import styles from './charts.module.css'
import { formatTooltipAmount } from './scales'

export interface TooltipEntry {
  label: string
  amount?: number
  /** Preformatted text value (used for percentages or custom rates). */
  value?: string
  tone?: 'default' | 'positive' | 'negative'
}

export interface ChartTooltipProps {
  visible: boolean
  /** Horizontal position in percent (0..100) within the chart frame. */
  xPercent: number
  /** Vertical position in percent (0..100) within the chart frame. */
  yPercent: number
  title: string
  entries: readonly TooltipEntry[]
}

export default function ChartTooltip(props: ChartTooltipProps) {
  const clampedX = () => Math.max(16, Math.min(84, props.xPercent))
  const clampedY = () => Math.max(18, Math.min(92, props.yPercent))

  return (
    <Show when={props.visible}>
      <div
        class={styles.tooltip}
        role="status"
        aria-live="polite"
        data-test-id="svg-chart-tooltip"
        style={{
          left: `${clampedX()}%`,
          top: `${clampedY()}%`,
        }}
      >
        <div class={styles.tooltipTitle}>{props.title}</div>
        <For each={props.entries}>
          {(entry) => (
            <div class={styles.tooltipRow}>
              <span class={styles.tooltipLabel}>{entry.label}</span>
              <span
                class={styles.tooltipAmount}
                classList={{
                  [styles.tooltipAmountPositive]: entry.tone === 'positive',
                  [styles.tooltipAmountNegative]: entry.tone === 'negative',
                }}
                data-test-id="svg-chart-tooltip-amount"
              >
                {entry.value ?? formatTooltipAmount(entry.amount ?? 0)}
              </span>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}
