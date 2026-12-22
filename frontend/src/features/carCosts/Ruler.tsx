/** What the car takes of net pay, on a ruler with the rules of thumb marked on it. */
import { createMemo, For, Show } from 'solid-js'
import { createChartBox } from '../../components/charts'
import { drawRuler, RULE_NAMES } from './drawRuler'
import own from './WhatIf.module.css'
import type { Share } from './drawRuler'

const LINE = 62
/** Where a mark's line ends: the taller one's, and the lower one's. */
const topOf = (mark: { tall: boolean }) => (mark.tall ? 14 : 40)

export default function Ruler(props: { shares: readonly [Share, Share] }) {
  const box = createChartBox({ width: 350, height: 0 })
  const drawing = createMemo(() => drawRuler(props.shares, box.width()))
  const said = () =>
    `${props.shares.map((share) => `${share.names[0]} ${share.amount}`).join(', ')} of net pay. The rules of thumb are at 10%, and from 15 to 20%.`
  return (
    <div class={own.rulerBox} ref={box.ref}>
      <svg
        class={own.ruler}
        width={box.width()}
        height={124}
        role="img"
        aria-label={said()}
        data-test-id="car-ruler"
      >
        <rect
          class={own.band}
          x={drawing().rule.from}
          y={LINE - 8}
          width={drawing().rule.to - drawing().rule.from}
          height={16}
        />
        <path class={own.base} d={`M${drawing().ticks[0].x} ${LINE}H${drawing().ticks[5].x}`} />
        <For each={drawing().ticks}>
          {(tick) => (
            <>
              <path class={own.base} d={`M${tick.x} ${LINE - 8}v16`} />
              <Show when={tick.label}>
                <text class={own.small} x={tick.x} y={LINE + 26} text-anchor={tick.anchor}>
                  {tick.label}
                </text>
              </Show>
            </>
          )}
        </For>
        <path class={own.base} d={`M${drawing().rule.x} ${LINE - 8}v16`} />
        <For each={drawing().ruleNames}>
          {(x, index) => (
            <text class={own.small} x={x} y={LINE + 46}>
              {RULE_NAMES[index()]}
            </text>
          )}
        </For>
        <For each={drawing().marks}>
          {(mark) => (
            <g data-mark={mark.key}>
              <path d={`M${mark.x} ${LINE}V${topOf(mark)}`} />
              <circle cx={mark.x} cy={LINE} r={5} />
              <text x={mark.textX} y={topOf(mark) + 6}>
                {mark.name} <tspan>{mark.amount}</tspan>
              </text>
            </g>
          )}
        </For>
      </svg>
    </div>
  )
}
