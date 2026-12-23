/**
 * The seven circles, each round the ones before it (growthShape.ts), with the words that stand in them.
 * Each circle's words are its link, `#progress/<n>`: a fingertip tall, and no two overlap.
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { PILLS } from '../../../../shared/guidance/ledger'
import { circleHash } from '../../core/progressRoute'
import styles from './Growth.module.css'
import { growthOf, toneOf, tookThatFits } from './growthShape'
import type { JSX } from 'solid-js'
import type { PathCircle } from '../../../../shared/guidance/path'
import type { GrowthSize } from './growthShape'

/** The height of the unseen line in Growth.module.css, in px, at the usual text size. */
const LINE = 20

export default function Growth(props: {
  circles: readonly PathCircle[]
  size: GrowthSize
  /** The drawing's own column, in px. */
  width: number
  /** Draw it growing: once, when the page first opens. */
  grow: boolean
}): JSX.Element {
  /** How much larger the browser draws the words than the CSS asks: a phone set to larger text. */
  const [text, setText] = createSignal(1)
  let line!: HTMLElement
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => {
      setText(line.getBoundingClientRect().height / LINE || 1)
    })
    watch.observe(line)
    onCleanup(() => {
      watch.disconnect()
    })
  })
  const art = createMemo(() =>
    growthOf(props.circles, { size: props.size, width: props.width, text: text() })
  )
  const done = () => props.circles.filter((c) => c.state === 'reached').length
  /** Wider than its column, the drawing runs off both sides of it. */
  const runsOver = () => art().width > props.width
  /** The outermost first, as they stand from the top of the page down. */
  const outward = createMemo(() => art().rings.map((_, i) => props.circles.length - 1 - i))
  return (
    <div
      class={styles.growth}
      data-size={props.size}
      data-grow={props.grow ? '' : undefined}
      data-over={runsOver() ? '' : undefined}
      style={{ height: `${art().height}px` }}
    >
      <i ref={line} class={styles.line} aria-hidden="true">
        0
      </i>
      <div class={styles.inside} style={{ width: `${art().width}px`, height: `${art().height}px` }}>
        <svg
          viewBox={`0 0 ${art().width} ${art().height}`}
          width={art().width}
          height={art().height}
          aria-hidden="true"
        >
          <For each={art().rings}>
            {(ring, i) => {
              const state = () => props.circles[i()].state
              return (
                <g
                  data-ring={ring.circle}
                  data-state={state()}
                  style={{
                    '--n': i(),
                    '--tone': state() === 'reached' ? toneOf(i(), done()) : undefined,
                  }}
                >
                  <For each={ring.lines}>
                    {(line) =>
                      line.d ? (
                        <path d={line.d} />
                      ) : (
                        <circle
                          cx={art().x}
                          cy={Math.round((art().base - line.r!) * 100) / 100}
                          r={line.r}
                          stroke-width={line.width}
                          data-edge={line.edge ? '' : undefined}
                        />
                      )
                    }
                  </For>
                </g>
              )
            }}
          </For>
        </svg>
        <For each={outward()}>
          {(i) => {
            const circle = () => props.circles[i]
            const ring = () => art().rings[i]
            return (
              <a
                class={styles.name}
                href={circleHash(circle().circle)}
                aria-haspopup="dialog"
                data-state={circle().state}
                data-circle-row={circle().circle}
                data-test-id="circle-row"
                style={{
                  '--n': i,
                  top: `${ring().label.top}px`,
                  height: `${ring().label.height}px`,
                  'padding-top': `${ring().label.pad}px`,
                  width: `${ring().label.width}px`,
                }}
              >
                <b>{circle().name}</b>
                <Show when={circle().at}>
                  <strong
                    style={{
                      'font-size': ring().figurePx === null ? undefined : `${ring().figurePx}px`,
                    }}
                  >
                    {circle().at}
                  </strong>
                </Show>
                <Show
                  when={
                    circle().state === 'reached'
                      ? tookThatFits(circle().took, ring(), props.size, text())
                      : circle().under
                  }
                >
                  {(words) => <span>{words()}</span>}
                </Show>
                <i class={styles.said}>, {PILLS[circle().state]}</i>
              </a>
            )
          }}
        </For>
      </div>
    </div>
  )
}
