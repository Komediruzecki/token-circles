/** The seven circles as linked rings (chainShape.ts): a row on the page, and a sheet's pager. */
import { createMemo, createUniqueId, For, Show } from 'solid-js'
import styles from './Chain.module.css'
import { centreOf, chainOf, madeOf, outerRadius, radiiOf } from './chainShape'
import { toneOf } from './growthShape'
import type { JSX } from 'solid-js'
import type { PathCircle } from '../../../../shared/guidance/path'
import type { ChainSize } from './chainShape'

export default function Chain(props: {
  circles: readonly PathCircle[]
  size: ChainSize
  /** The circle being read: the others stand back. */
  on?: number
}): JSX.Element {
  const id = `chain-${createUniqueId()}`
  const states = createMemo(() => props.circles.map((c) => c.state).join(' '))
  const drawing = createMemo(() => {
    states()
    return chainOf(
      props.circles.map((c) => c.state),
      props.size
    )
  })
  const done = () => props.circles.filter((c) => c.state === 'reached').length
  const y = () => props.size.ring / 2
  const middle = () => outerRadius(props.size) - props.size.band / 2
  const edge = (j: number) => (j === 0 || j === props.size.lines - 1 ? '' : undefined)

  const Ring = (ring: { i: number }): JSX.Element => {
    const circle = () => props.circles[ring.i]
    const x = () => centreOf(props.size, ring.i)
    const share = () => circle().measure ?? 0
    return (
      <Show when={circle().state !== 'later'} fallback={<circle cx={x()} cy={y()} r={middle()} />}>
        <circle
          class={styles.halo}
          cx={x()}
          cy={y()}
          r={middle()}
          stroke-width={props.size.band + props.size.gap * 2}
        />
        <Show
          when={circle().state === 'current'}
          fallback={
            <For each={radiiOf(props.size)}>
              {(r, j) => <circle cx={x()} cy={y()} r={r} data-edge={edge(j())} />}
            </For>
          }
        >
          <For each={radiiOf(props.size).filter((_, j) => edge(j) === '')}>
            {(r) => <circle cx={x()} cy={y()} r={r} />}
          </For>
          <Show when={share() > 0 ? madeOf(props.size, ring.i, share()) : null}>
            {(made) => (
              <>
                <For each={made().arcs}>
                  {(d, j) => <path d={d} data-edge={edge(j())} data-fill="" />}
                </For>
                <path d={made().ends} data-edge="" />
              </>
            )}
          </Show>
        </Show>
      </Show>
    )
  }

  return (
    <svg
      class={styles.chain}
      viewBox={`0 0 ${drawing().width} ${drawing().height}`}
      width={drawing().width}
      height={drawing().height}
      aria-hidden="true"
    >
      <For each={drawing().pieces}>
        {(piece, k) => (
          <g
            class={styles.ring}
            data-state={props.circles[piece.i].state}
            data-back={props.on !== undefined && props.on !== piece.i + 1 ? '' : undefined}
            style={{
              '--tone':
                props.circles[piece.i].state === 'reached' ? toneOf(piece.i, done()) : undefined,
            }}
          >
            <Show when={piece.clip} fallback={<Ring i={piece.i} />}>
              {(box) => (
                <>
                  <clipPath id={`${id}-${k()}`}>
                    <rect x={box()[0]} y={box()[1]} width={box()[2]} height={box()[3]} />
                  </clipPath>
                  <g clip-path={`url(#${id}-${k()})`}>
                    <Ring i={piece.i} />
                  </g>
                </>
              )}
            </Show>
          </g>
        )}
      </For>
    </svg>
  )
}
