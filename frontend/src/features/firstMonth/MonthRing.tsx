/**
 * The month as a ring: its days run round the outside, and the band inside is what the month still
 * has to spend, so it empties as the money leaves. Drawn in the theme's tokens, in a box of 240 like
 * the Dashboard's own ring (dashboardRedesign/BudgetOrbit.tsx), and hidden from a screen reader: the
 * slider it stands in says the same in words (FirstMonth.tsx).
 */
import { createSignal, createUniqueId, For, onMount, Show } from 'solid-js'
import { iconFromUserValue } from '../../components/CategoryIcon'
import { reducedMotion } from '../../core/motion'
import { BILLS, DAYS, ICON_OF, nextBill, PAY, spentBy } from './month'
import styles from './MonthRing.module.css'
import type { Payment } from './month'

/** The ring of days, in the units of the box. */
export const DAYS_RADIUS = 102
export const BOX = 240
const BAND_RADIUS = 82
const BAND = 12
/** What a round end adds to the band, as a part of the whole turn. */
const CAP = BAND / 2 / (Math.PI * 2 * BAND_RADIUS)
/** In how many pieces the way already gone is drawn, each a little brighter than the one before. */
const PIECES = 20

const angleOf = (day: number) => (day / DAYS) * Math.PI * 2 - Math.PI / 2
const at = (day: number, radius = DAYS_RADIUS) => ({
  x: Math.cos(angleOf(day)) * radius,
  y: Math.sin(angleOf(day)) * radius,
})
/** Where a day stands, from the middle of the ring, as parts of the box's width. */
export const placeOf = (day: number) => {
  const { x, y } = at(day)
  return { x: x / BOX, y: y / BOX }
}

/** The app's phone has two outlines, which run together at this size. */
const PHONE = 'M8 2.5h8a2 2 0 012 2v15a2 2 0 01-2 2H8a2 2 0 01-2-2v-15a2 2 0 012-2zM11 18h2'
const iconPath = (bill: Payment) =>
  bill.name === 'phone' ? PHONE : iconFromUserValue(ICON_OF[bill.name])?.path

const fixed = (value: number) => value.toFixed(2)

/** The arrows that show which way it turns, halfway between two days so that they lie on no day's dot. */
const HINTS = [3.5, 4.5, 5.5]

function wayGone(piece: number, day: number): string {
  const from = at((day * piece) / PIECES)
  const to = at((day * (piece + 1)) / PIECES)
  return `M${fixed(from.x)} ${fixed(from.y)}A${DAYS_RADIUS} ${DAYS_RADIUS} 0 0 1 ${fixed(to.x)} ${fixed(to.y)}`
}

interface MonthRingProps {
  /** The day the dot is on; between two days while it turns. */
  day: number
  /** What a car would take of the month, as a part of the pay. */
  carShare: number
  /** The month is over: what is left is kept. */
  kept: boolean
  /** The bills open into their icons. */
  bills: boolean
  /** The bill picked out, by its place among them. */
  picked: number | null
  /** Shows which way the dot goes. */
  hint: boolean
}

export default function MonthRing(props: MonthRingProps) {
  const id = createUniqueId()
  // The band draws itself once, as the screen opens.
  const [drawn, setDrawn] = createSignal(reducedMotion())
  onMount(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)))
  })

  const spent = () => (drawn() ? spentBy(props.day + 1e-6) / PAY : 0)
  /** A part of the band, from the end of what is spent. */
  const band = (length: number) => ({
    'stroke-dasharray': `${Math.max(0, length - CAP * 2).toFixed(4)} 2`,
    'stroke-dashoffset': (-(spent() + CAP)).toFixed(4),
  })
  const next = () => nextBill(props.day + 0.01)

  return (
    <svg
      class={styles.ring}
      viewBox={`${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}`}
      aria-hidden="true"
      data-bills={props.bills ? 'open' : undefined}
    >
      <defs>
        <linearGradient
          id={`${id}-left`}
          gradientUnits="userSpaceOnUse"
          gradientTransform="rotate(90)"
          x1={-BAND_RADIUS}
          y1={-BAND_RADIUS}
          x2={BAND_RADIUS}
          y2={BAND_RADIUS}
        >
          <stop offset="0" class={styles.leftFrom} />
          <stop offset="1" class={styles.leftTo} />
        </linearGradient>
        <radialGradient id={`${id}-halo`}>
          <stop offset="0.12" class={styles.haloFrom} />
          <stop offset="1" class={styles.haloTo} />
        </radialGradient>
      </defs>

      <circle class={styles.orbit} r={DAYS_RADIUS} />
      <circle class={styles.track} r={BAND_RADIUS} stroke-width={BAND} />
      <g transform="rotate(-90)" stroke-width={BAND}>
        <circle
          class={styles.band}
          r={BAND_RADIUS}
          pathLength="1"
          stroke={`url(#${id}-left)`}
          style={band(1 - spent())}
        />
        <circle
          class={styles.band}
          classList={{ [styles.car]: true }}
          r={BAND_RADIUS}
          pathLength="1"
          data-on={props.carShare > 0 ? '' : undefined}
          style={band(Math.min(props.carShare, 1 - spent()))}
        />
        <circle
          class={styles.band}
          classList={{ [styles.kept]: true }}
          r={BAND_RADIUS}
          pathLength="1"
          data-on={props.kept ? '' : undefined}
          style={band(props.kept ? 1 - spent() : 0)}
        />
      </g>

      <g class={styles.gone}>
        <For each={Array.from({ length: PIECES }, (_, piece) => piece)}>
          {(piece) => (
            <path
              d={wayGone(piece, props.day)}
              opacity={(0.14 + 0.86 * ((piece + 1) / PIECES) ** 2.2).toFixed(2)}
            />
          )}
        </For>
      </g>
      <g class={styles.days}>
        <For each={Array.from({ length: DAYS }, (_, index) => index + 1)}>
          {(day) => (
            <circle
              cx={fixed(at(day).x)}
              cy={fixed(at(day).y)}
              r="1.5"
              data-past={day <= props.day ? '' : undefined}
            />
          )}
        </For>
      </g>
      <For each={BILLS}>
        {(bill, index) => (
          <g
            class={styles.bill}
            style={{ '--x': `${fixed(at(bill.day).x)}px`, '--y': `${fixed(at(bill.day).y)}px` }}
            data-past={bill.day <= props.day + 0.01 ? '' : undefined}
            data-next={bill === next() ? '' : undefined}
            data-picked={props.bills && props.picked === index() ? '' : undefined}
          >
            <circle r="12" />
            <path transform="translate(-7 -7) scale(0.583)" d={iconPath(bill)} />
          </g>
        )}
      </For>

      <Show when={props.hint}>
        <g class={styles.hint}>
          <For each={HINTS}>
            {(day, index) => (
              <g
                transform={`translate(${fixed(at(day).x)} ${fixed(at(day).y)}) rotate(${fixed((day / DAYS) * 360)})`}
              >
                <path class={styles.hand} d="M-3-5 3 0-3 5" opacity={0.7 - index() * 0.18} />
              </g>
            )}
          </For>
        </g>
      </Show>
      <g transform={`translate(${fixed(at(props.day).x)} ${fixed(at(props.day).y)})`}>
        <g class={styles.hand}>
          <circle class={styles.halo} r="32" style={{ '--glow': `url(#${id}-halo)` }} />
          <circle class={styles.dot} r="10" />
          <circle class={styles.focus} r="20" />
        </g>
      </g>
    </svg>
  )
}
