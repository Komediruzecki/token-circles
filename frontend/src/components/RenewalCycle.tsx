/**
 * RenewalCycle — the monthly billing cycle drawn as an orbit.
 * The ring is the current month (day 1 at 12 o'clock, sweeping clockwise);
 * every subscription is a disc with its own mark at its renewal day, as on Bills' orbit,
 * its size set by cost. They are one group, so they share one edge. A dot marks today, so
 * the gap to the next renewal reads at a glance, and the core holds the month's total.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { calendarDay } from '../../../shared/dateFormat'
import { formatCurrency, getLocalCurrency } from '../core/api'
import { RecurringBrandSvgGlyph } from '../features/billsRedesign/RecurringIconTile'
import { RENEWALS } from './renewalCycle.messages'
import styles from './RenewalCycle.module.css'

export interface RenewalCycleSub {
  name: string
  amount: number
  due_date?: string | null
}

export interface RenewalCycleProps {
  subs: RenewalCycleSub[]
  /** Total shown in the core; defaults to the sum of `subs`. */
  total?: number
}

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())

const C = 120
const R = 86
/** Coins that renew within a day or two would cover each other: the next one moves in, or out. */
const LANES = [R, 60, 112]
const MARK = 13
/** "Today" as it is set (.todayLabel): its width, and how far it stands above its baseline. */
const WORD = { w: 34, h: 9 }

/**
 * Day-of-month (1-based) from a date string, or null if unparseable. Read from the date itself:
 * new Date('2026-12-20') is midnight UTC, the 19th anywhere west of UTC.
 */
const dayOf = (iso?: string | null): number | null => calendarDay(iso)?.day ?? null

export default function RenewalCycle(props: RenewalCycleProps) {
  const [hover, setHover] = createSignal<number | null>(null)

  // "Now" only pins the today-marker and the month length; it never feeds a
  // reactive computation that must survive a resume, so new Date() is fine here.
  const now = new Date()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const todayDay = now.getDate()

  const angleRad = (day: number) => {
    const frac = (Math.min(Math.max(day, 1), daysInMonth) - 1) / daysInMonth
    return (frac * 360 - 90) * (Math.PI / 180)
  }
  const point = (day: number, r: number) => {
    const a = angleRad(day)
    return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) }
  }

  const model = createMemo(() => {
    const list = (props.subs || []).filter((s) => s.amount > 0)
    const maxAmount = list.reduce((m, s) => Math.max(m, s.amount), 0) || 1
    const placed: Array<{ x: number; y: number; r: number }> = []
    const sats = list.map((s) => {
      const day = dayOf(s.due_date) ?? 1
      const r = 9 + Math.sqrt(s.amount / maxAmount) * 3
      const spots = LANES.map((lane) => ({ ...point(day, lane), r }))
      const free = (spot: { x: number; y: number }) =>
        placed.every((o) => Math.hypot(o.x - spot.x, o.y - spot.y) >= o.r + r + 1)
      const spot = spots.find(free) ?? spots[0]!
      placed.push(spot)
      return {
        name: s.name,
        amount: s.amount,
        day,
        ...spot,
      }
    })
    const total = props.total ?? list.reduce((sum, s) => sum + s.amount, 0)
    return { sats, total }
  })

  const today = point(todayDay, R)
  // Its name reads away from the ring: beside the dot, or above or below it at the top and bottom,
  // and as far out as the coins around it ask for.
  const across = (today.x - C) / R
  const down = (today.y - C) / R
  const wordAt = (out: number) => {
    const at = point(todayDay, R + out)
    const back = across > 0.4 ? 0 : across < -0.4 ? WORD.w : WORD.w / 2
    return { x: at.x - back, y: at.y + (WORD.h / 2) * (1 + down) }
  }
  const todayName = createMemo(() => {
    const clear = (word: { x: number; y: number }) =>
      model().sats.every((s) => {
        const dx = Math.max(word.x - s.x, 0, s.x - word.x - WORD.w)
        const dy = Math.max(word.y - WORD.h - s.y, 0, s.y - word.y)
        return Math.hypot(dx, dy) >= s.r + 2
      })
    for (let out = 9; out < 48; out += 2) {
      const word = wordAt(out)
      if (clear(word)) return word
    }
    return wordAt(9)
  })
  const dimmed = (i: number) => hover() !== null && hover() !== i

  return (
    <Show when={model().sats.length > 0}>
      <div class={styles.wrap}>
        <svg
          viewBox="0 0 240 240"
          class={styles.svg}
          role="img"
          aria-label={RENEWALS.about({ total: money(model().total) })}
        >
          {/* month cycle track */}
          <circle
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke="var(--budget-bar-bg)"
            stroke-width="2"
            stroke-dasharray="1 5"
            stroke-linecap="round"
          />

          <circle cx={today.x} cy={today.y} r="3" fill="var(--primary)" />
          <text x={todayName().x} y={todayName().y} class={styles.todayLabel}>
            {RENEWALS.today}
          </text>

          {/* subscription satellites */}
          <For each={model().sats}>
            {(s, i) => (
              <g
                class={styles.sat}
                classList={{ [styles.dim]: dimmed(i()) }}
                onMouseEnter={() => setHover(i())}
                onMouseLeave={() => setHover(null)}
              >
                <title>{RENEWALS.one({ name: s.name, amount: money(s.amount), day: s.day })}</title>
                <line x1={C} y1={C} x2={s.x} y2={s.y} class={styles.spoke} />
                <circle cx={s.x} cy={s.y} r={s.r} class={styles.coin} />
                <g transform={`translate(${s.x - MARK / 2}, ${s.y - MARK / 2})`}>
                  <RecurringBrandSvgGlyph
                    item={{ name: s.name, type: 'subscription' }}
                    size={MARK}
                  />
                </g>
              </g>
            )}
          </For>

          {/* core total */}
          <circle cx={C} cy={C} r="46" class={styles.core} />
          <text x={C} y={C - 2} text-anchor="middle" class={styles.coreValue}>
            {money(model().total)}
          </text>
          <text x={C} y={C + 16} text-anchor="middle" class={styles.coreLabel}>
            {RENEWALS.perMonth}
          </text>
        </svg>
      </div>
    </Show>
  )
}
