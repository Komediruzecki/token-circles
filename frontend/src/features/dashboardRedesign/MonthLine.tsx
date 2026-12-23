/**
 * Prototype: the month line, the first line on the Dashboard. The line is the month shown, a mark
 * stands on each day a bill falls due, and the look's traveller runs to today and stays there as
 * the coin. Past months are lit to their end; a month to come has no coin yet.
 */
import { createEffect, createMemo, For, onCleanup, onMount, Show } from 'solid-js'
import { reducedMotion, watchDivider } from '../../components/dividerMotion'
import { nextDue } from '../billDue'
import { followPointer, rollIn, spinDown } from './monthCoin'
import styles from './MonthLine.module.css'
import type { Bill } from '../../types/models'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return { y: y!, m: m! - 1, d: d! }
}

/** The days of the month (1 to n) on which a bill falls due, with the bills due on each. */
export function dueDaysInMonth(bills: Bill[], year: number, month: number): Map<number, Bill[]> {
  const days = new Date(year, month + 1, 0).getDate()
  const out = new Map<number, Bill[]>()
  const add = (day: number, b: Bill) => {
    if (day < 1 || day > days) return
    out.set(day, [...(out.get(day) ?? []), b])
  }
  for (const b of bills) {
    if (b.is_active === false || b.is_active === 0) continue
    const due = nextDue(b)
    if (!due) continue
    const d = parse(due)
    const freq = (b.frequency ?? 'monthly').toLowerCase()
    const monthsApart = (year - d.y) * 12 + (month - d.m)
    if (freq === 'weekly' || freq === 'biweekly' || freq === 'daily') {
      const step = freq === 'daily' ? 1 : freq === 'weekly' ? 7 : 14
      const first = new Date(year, month, 1).getTime()
      const at = new Date(d.y, d.m, d.d).getTime()
      const dayMs = 86400000
      const offset = Math.round((first - at) / dayMs)
      let k = ((-offset % step) + step) % step
      for (; k < days; k += step) add(k + 1, b)
    } else if (freq === 'yearly' || freq === 'annual' || freq === 'annually') {
      if (d.m === month) add(Math.min(d.d, days), b)
    } else if (freq === 'quarterly') {
      if (((monthsApart % 3) + 3) % 3 === 0) add(Math.min(d.d, days), b)
    } else {
      add(Math.min(d.d, days), b)
    }
  }
  return out
}

interface MonthLineProps {
  year: number
  /** 0 to 11. */
  month: number
  /** Today, YYYY-MM-DD. */
  today: string
  bills: Bill[]
  /** The page's figures are in: the line waits for them before it draws. */
  ready: boolean
  class?: string
}

export default function MonthLine(props: MonthLineProps) {
  let rootRef: HTMLDivElement | undefined
  let lineRef: HTMLDivElement | undefined
  let boxRef: HTMLSpanElement | undefined
  let windowRef: HTMLSpanElement | undefined
  let stripRef: HTMLSpanElement | undefined
  let litRef: HTMLDivElement | undefined
  let reveal: (() => void) | null = null
  let inView = false
  // The line draws once it is in view and the page's figures are in, whichever comes last.
  createEffect(() => {
    if (props.ready && inView) reveal?.()
  })
  const days = createMemo(() => new Date(props.year, props.month + 1, 0).getDate())
  const at = (day: number) => (day - 0.5) / days()
  const now = createMemo(() => {
    const t = parse(props.today)
    if (t.y === props.year && t.m === props.month) return { day: t.d, t: at(t.d), lit: at(t.d) }
    const past = t.y > props.year || (t.y === props.year && t.m > props.month)
    return past ? { day: days(), t: 1, lit: 1 } : { day: 0, t: 0, lit: 0 }
  })
  const due = createMemo(() => [...dueDaysInMonth(props.bills, props.year, props.month)])
  const label = createMemo(() => {
    const n = now()
    const left = due().filter(([d]) => d > n.day).length
    const where = n.day > 0 ? `day ${n.day} of ${days()}` : 'not started'
    return `${MONTHS[props.month]}: ${where}, ${left} ${left === 1 ? 'day' : 'days'} with bills still to come`
  })

  onMount(() => {
    const el = rootRef
    const line = lineRef
    if (!el || !line) return
    if (reducedMotion()) {
      el.dataset.state = 'shown'
      return
    }
    el.dataset.state = 'pre'
    let shown = false
    let stopFollow: (() => void) | undefined
    onCleanup(() => stopFollow?.())
    reveal = () => {
      if (shown) return
      shown = true
      el.dataset.state = 'drawn'
      const n = now()
      const parts =
        boxRef && windowRef && stripRef ? { box: boxRef, window: windowRef, strip: stripRef } : null
      if (n.t <= 0 || !parts) {
        el.dataset.state = 'shown'
        return
      }
      stopFollow?.()
      rollIn(parts, line, litRef ?? null, n.t, 140)
        .then(() => {
          el.dataset.state = 'shown'
          return spinDown(parts)
        })
        .then(() => {
          stopFollow = followPointer(parts)
        })
        .catch(() => {
          el.dataset.state = 'shown'
        })
    }
    onCleanup(
      watchDivider(el, {
        line,
        rerun: false,
        onReveal: () => {
          inView = true
          if (!props.ready) return
          reveal?.()
        },
        onReset: () => {
          shown = false
          el.dataset.state = 'pre'
        },
      })
    )
  })

  return (
    <div
      ref={rootRef}
      class={`${styles.month} ${props.class ?? ''}`}
      data-divider=""
      data-month-line=""
      data-test-id="dashboard-month-line"
    >
      <h2 class={styles.label}>{MONTHS[props.month]}</h2>
      <div
        class={styles.line}
        ref={lineRef}
        data-stage-line=""
        data-now={String(now().t)}
        role="img"
        aria-label={label()}
        style={{ '--lit': String(now().lit), '--now': String(now().t) }}
      >
        <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none" aria-hidden="true">
          <path class={styles.groove} d="M0,15 Q500,-3 1000,15" />
          <path class={styles.base} d="M0,15 Q500,-3 1000,15" />
        </svg>
        {/* The part of the month that has passed, lit as the traveller crosses it. */}
        <div class={styles.litWrap} ref={litRef} aria-hidden="true">
          <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none">
            <path class={styles.lit} d="M0,15 Q500,-3 1000,15" />
          </svg>
        </div>
        {/* The week marks and the bills' days draw with the line, in one clip. */}
        <div class={styles.marks} aria-hidden="true">
          <For each={[1, 8, 15, 22, 29].filter((d) => d <= days())}>
            {(d) => (
              <span class={styles.tick} style={{ '--t': String(at(d)) }} aria-hidden="true" />
            )}
          </For>
          <For each={due()}>
            {([day, bills], i) => (
              <span
                class={styles.due}
                classList={{ [styles.duePast]: day <= now().day }}
                style={{ '--t': String(at(day)), '--i': String(i()), '--n': String(bills.length) }}
                title={`${day} ${MONTHS[props.month]}: ${bills.map((b) => b.name).join(', ')}`}
                aria-hidden="true"
              />
            )}
          </For>
        </div>
        <Show when={now().t > 0}>
          <span class={styles.contact} style={{ '--t': String(now().t) }} aria-hidden="true" />
          <span class={styles.today} style={{ '--t': String(now().t) }} aria-hidden="true">
            <span class={styles.coin} ref={boxRef}>
              <span class={styles.coinWindow} ref={windowRef}>
                <span class={styles.coinStrip} ref={stripRef} />
              </span>
            </span>
          </span>
          <span class={styles.dayNum} style={{ '--t': String(now().t) }} aria-hidden="true">
            {now().day}
          </span>
        </Show>
      </div>
    </div>
  )
}
