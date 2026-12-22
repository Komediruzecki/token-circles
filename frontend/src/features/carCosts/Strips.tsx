/** An average month of keeping the car, and of the change, in dashes of one size. */
import { createMemo, For, Show } from 'solid-js'
import { createChartBox } from '../../components/charts'
import styles from './CarCosts.module.css'
import { whole } from './carWords'
import { drawStrips, EDGE } from './drawStrips'
import own from './WhatIf.module.css'
import type { Month } from './drawStrips'

const HEIGHT = 26

export default function Strips(props: {
  rows: readonly { name: string; month: Month }[]
  currency: string
}) {
  const box = createChartBox({ width: 270, height: 0 })
  const drawn = createMemo(() =>
    drawStrips(
      props.rows.map((row) => row.month),
      box.width()
    )
  )
  const said = () =>
    props.rows
      .map(({ name, month }) => {
        const paid = `${name}, ${whole(month.paid, props.currency)} a month paid`
        return month.lost > 0 ? `${paid} and ${whole(month.lost, props.currency)} lost` : paid
      })
      .join('. ')
  return (
    <figure class={own.strips} role="img" aria-label={said()} data-test-id="car-strips">
      <div class={own.stripRows} aria-hidden="true">
        <div class={own.stripNames}>
          <For each={props.rows}>{(row) => <span>{row.name}</span>}</For>
        </div>
        <div class={own.stripBox} ref={box.ref}>
          <For each={drawn().rows}>
            {(row) => {
              const dashes = () => row.paid + row.lost
              const { pitch, dash } = drawn()
              return (
                <svg width={box.width()} height={HEIGHT}>
                  <rect
                    class={own.tar}
                    width={(dashes() * pitch + 2 * EDGE).toFixed(1)}
                    height={HEIGHT}
                  />
                  <For each={Array.from({ length: dashes() })}>
                    {(_, index) => (
                      <rect
                        class={index() < row.paid ? styles.dashPaid : styles.dashLost}
                        x={(EDGE + pitch * index() + (pitch - dash) / 2).toFixed(2)}
                        y={10}
                        width={dash.toFixed(2)}
                        height={6}
                        rx={1}
                      />
                    )}
                  </For>
                </svg>
              )
            }}
          </For>
        </div>
      </div>
      <figcaption class={styles.key} aria-hidden="true">
        <span>
          <i class={styles.markPaid} />
          Paid
        </span>
        <Show when={props.rows.some((row) => row.month.lost > 0)}>
          <span>
            <i class={styles.markLost} />
            Lost
          </span>
        </Show>
        <span class={styles.keyEnd}>1 dash, {whole(drawn().perDash, props.currency)} a month</span>
      </figcaption>
    </figure>
  )
}
