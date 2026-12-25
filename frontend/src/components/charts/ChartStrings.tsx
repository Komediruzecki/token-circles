import { createMemo, createUniqueId, For } from 'solid-js'
import styles from './charts.module.css'
import type { ChartString, StringKind } from './stringLayout'

const FADES = {
  kept: [1, 0.72],
  hung: [0.95, 0],
} as const

/**
 * The strings of a chart, a group for each point, so that the one in hand can stand out. What colour a
 * lit string has is the chart's `--string` (charts.module.css).
 */
export default function ChartStrings(props: {
  strings: readonly ChartString[]
  /** The point in hand; left out, all stand alike. */
  active?: number | null
}) {
  const id = createUniqueId()
  const groups = createMemo(() => {
    const byPoint = new Map<number, ChartString[]>()
    for (const s of props.strings) {
      const group = byPoint.get(s.index)
      if (group) group.push(s)
      else byPoint.set(s.index, [s])
    }
    return [...byPoint].map(([index, strings]) => ({ index, strings }))
  })
  const fill = (kind: StringKind) =>
    kind === 'kept' || kind === 'hung' ? `url(#${id}-${kind})` : `url(#${id}-spent)`
  const width = (kind: StringKind) => (kind === 'kept' ? 1.5 : kind === 'hung' ? 1.2 : 1)
  return (
    <g aria-hidden="true">
      <defs>
        <For each={['kept', 'hung'] as const}>
          {(kind) => (
            <linearGradient id={`${id}-${kind}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" class={styles.stopLit} stop-opacity={FADES[kind][0]} />
              <stop offset="1" class={styles.stopLit} stop-opacity={FADES[kind][1]} />
            </linearGradient>
          )}
        </For>
        <linearGradient id={`${id}-spent`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class={styles.stopInk} stop-opacity="0.4" />
          <stop offset="1" class={styles.stopInk} stop-opacity="0.1" />
        </linearGradient>
      </defs>
      <For each={groups()}>
        {(group) => (
          <g
            class={styles.stringGroup}
            classList={{
              [styles.stringGroupBack]: (props.active ?? group.index) !== group.index,
            }}
            data-point={group.index}
          >
            <For each={group.strings}>
              {(s) =>
                s.kind === 'short' || s.kind === 'below' ? (
                  <line
                    x1={s.x}
                    x2={s.x}
                    y1={s.top}
                    y2={s.bottom}
                    class={`${styles.stringDashed} ${s.kind === 'short' ? styles.stringShort : ''}`}
                    style={{ 'transform-origin': `0 ${s.from}px` }}
                    data-string={s.at.toFixed(3)}
                    data-lit="true"
                    data-kind={s.kind}
                  />
                ) : (
                  <rect
                    x={s.x - width(s.kind) / 2}
                    y={s.top}
                    width={width(s.kind)}
                    height={s.bottom - s.top}
                    fill={fill(s.kind)}
                    class={styles.string}
                    style={{ 'transform-origin': `0 ${s.from}px` }}
                    data-string={s.at.toFixed(3)}
                    data-lit={s.kind === 'spent' ? undefined : 'true'}
                    data-kind={s.kind}
                  />
                )
              }
            </For>
          </g>
        )}
      </For>
    </g>
  )
}
