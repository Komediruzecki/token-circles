/**
 * One kilometre of road, with a dash for each cent it costs: solid where it is paid, open where it
 * is lost without a payment. road.ts works out where each one lies.
 */
import { createMemo, For, Show } from 'solid-js'
import { createChartBox } from '../../components/charts'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import { partName, roadNames } from './carWords'
import { drawRoad } from './road'
import type { CarFigures, CarPartKey } from '../../../../shared/carCosts/model'
import type { CarPower } from '../../../../shared/carCosts/typical'
import type { KmWords } from './carWords'

const PHONE = { runs: 3, gap: 78 }
const WIDE = { runs: 2, gap: 92 }
/** From this width a run holds enough dashes for two of them to do. */
const WIDE_FROM = 520

export default function Road(props: {
  figures: CarFigures
  power: CarPower
  words: KmWords
  /** The part whose dashes stand out, or null for all of them. */
  lit: CarPartKey | null
}) {
  const box = createChartBox({ width: 350, height: 0 })
  /** Paid first, then lost, each dearest first, as the list below has them. */
  const parts = createMemo(() => {
    const { parts: all } = props.figures
    return [...all.filter((part) => part.paid), ...all.filter((part) => !part.paid)]
  })
  const paid = createMemo(() => new Set(parts().flatMap((part) => (part.paid ? [part.key] : []))))
  const drawing = createMemo(() => {
    const width = box.width()
    return drawRoad(
      parts().map((part) => ({
        key: part.key,
        steps: props.figures.km.parts[part.key] ?? 0,
        names: roadNames(part.key, props.power),
        amount: props.words.short(props.figures.km.parts[part.key] ?? 0),
      })),
      { width, ...(width >= WIDE_FROM ? WIDE : PHONE) }
    )
  })
  const said = () => {
    const each = parts()
      .map((part) => ({ part, steps: props.figures.km.parts[part.key] ?? 0 }))
      .filter(({ steps }) => steps > 0)
      .map(({ part, steps }) => `${partName(part.key, props.power)} ${props.words.long(steps)}`)
    return CAR_COSTS.road({
      total: props.words.long(props.figures.km.total),
      parts: each.join(', '),
    })
  }
  const dim = (key: string) => (props.lit !== null && props.lit !== key ? '' : undefined)

  return (
    <figure class={styles.roadBox} ref={box.ref}>
      <svg
        class={styles.road}
        width={drawing().width}
        height={drawing().height}
        viewBox={`0 0 ${drawing().width} ${drawing().height}`}
        role="img"
        aria-label={said()}
        data-test-id="car-road"
      >
        <path class={styles.tar} d={drawing().path} />
        <For each={drawing().cuts}>
          {(cut) => (
            <path
              class={styles.cut}
              d="M0 -13V13"
              transform={`translate(${cut.x.toFixed(1)} ${cut.y.toFixed(1)}) rotate(${cut.turn.toFixed(1)})`}
            />
          )}
        </For>
        <For each={drawing().dashes}>
          {(dash) => (
            <rect
              class={paid().has(dash.key as CarPartKey) ? styles.dashPaid : styles.dashLost}
              data-part={dash.key}
              data-dim={dim(dash.key)}
              x={(-dash.length / 2).toFixed(2)}
              y={-3}
              width={dash.length.toFixed(2)}
              height={6}
              rx={1}
              transform={`translate(${dash.x.toFixed(1)} ${dash.y.toFixed(1)}) rotate(${dash.turn.toFixed(1)})`}
            />
          )}
        </For>
        <For each={drawing().labels}>
          {(label) => (
            <text x={label.x.toFixed(1)} y={label.y} data-dim={dim(label.key)}>
              {label.name} <tspan>{label.amount}</tspan>
            </text>
          )}
        </For>
      </svg>
      <figcaption class={styles.key}>
        <span>
          <i class={styles.markPaid} />
          {CAR_COSTS.paid}
        </span>
        <Show when={parts().some((part) => !part.paid)}>
          <span>
            <i class={styles.markLost} />
            {CAR_COSTS.lost}
          </span>
        </Show>
        <span class={styles.keyEnd}>
          {CAR_COSTS.dash({ amount: props.words.long(drawing().perDash) })}
        </span>
      </figcaption>
    </figure>
  )
}
