/**
 * The month line, the first line on the Dashboard: the month shown, a mark on each day a bill falls
 * due, and a warm dot on today. A month gone by is lit to its end, and one to come has no dot yet.
 * The drawn ground composes its light on this line (core/ground.ts).
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js'
import { dueDatesBetween } from '../../../../shared/billSchedule'
import { monthOfDay } from '../../../../shared/billsDue'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { formatList } from '../../../../shared/i18n/format'
import { LINE_PATH, reducedMotion, watchLine } from '../../components/dividerMotion'
import { composeOn } from '../../core/ground'
import { nextDue } from '../billDue'
import { DASHBOARD } from './dashboard.messages'
import { goToToday } from './monthDot'
import styles from './MonthLine.module.css'
import type { Bill } from '../../types/models'

interface MonthLineProps {
  year: number
  /** 0 to 11. */
  month: number
  /** Today, YYYY-MM-DD. */
  today: string
  bills: readonly Bill[]
  /** The page's figures are in: the line waits for them before it draws. */
  ready: boolean
}

const WEEK_STARTS = [1, 8, 15, 22, 29]

interface DueDay {
  day: number
  date: string
  bills: Bill[]
  /** At least one of them is not paid yet. */
  open: boolean
}

/** The days of the month on which a bill falls due, in order, each with its bills. */
export function dueDays(
  bills: readonly Bill[],
  month: { start: string; end: string },
  today: string
): DueDay[] {
  const days = new Map<string, DueDay>()
  for (const bill of bills) {
    if (bill.is_active === false || bill.is_active === 0) continue
    for (const date of dueDatesBetween(bill, month.start, month.end, today)) {
      const due = days.get(date) ?? { day: Number(date.slice(8)), date, bills: [], open: false }
      due.bills.push(bill)
      due.open ||= date >= nextDue(bill)
      days.set(date, due)
    }
  }
  return [...days.values()].sort((a, b) => a.day - b.day)
}

export default function MonthLine(props: MonthLineProps) {
  let root!: HTMLDivElement
  let line!: HTMLDivElement
  let lit!: HTMLDivElement
  let dot: HTMLSpanElement | undefined

  const month = createMemo(() =>
    monthOfDay(`${props.year}-${String(props.month + 1).padStart(2, '0')}-01`)
  )
  const length = () => Number(month().end.slice(8))
  /** Where a day stands on the line, 0 to 1. */
  const at = (day: number) => (day - 0.5) / length()
  /** The day the dot is on, none in a month to come, and how far the line is lit. */
  const now = createMemo(() => {
    if (props.today < month().start) return { day: 0, at: 0 }
    if (props.today > month().end) return { day: length(), at: 1 }
    const day = Number(props.today.slice(8))
    return { day, at: at(day) }
  })
  const due = createMemo(() => dueDays(props.bills, month(), props.today))
  const name = () => monthName(props.month + 1, 'long')
  const label = () => {
    const { day } = now()
    const left = due().filter((d) => d.open && d.day > day).length
    return day > 0
      ? DASHBOARD.monthRunning(left, { month: name(), day, days: length() })
      : DASHBOARD.monthAhead(left, { month: name() })
  }

  const [state, setState] = createSignal<'pre' | 'drawn' | 'shown'>(
    reducedMotion() ? 'shown' : 'pre'
  )
  const [seen, setSeen] = createSignal(false)
  /** The line draws and the dot goes along it to today. */
  const play = async () => {
    setState('drawn')
    const today = now().at
    if (today > 0 && dot) {
      try {
        await goToToday(dot, line, lit, today, 140)
      } catch {
        // It was cut short: the dot stands where it belongs.
      }
    }
    setState('shown')
  }

  onMount(() => {
    if (state() === 'shown') return
    onCleanup(watchLine(root, { reveal: () => setSeen(true) }))
  })
  let played = false
  createEffect(() => {
    if (played || !seen() || !props.ready) return
    played = true
    void untrack(play)
  })
  // Again whenever the dot's place changes, so the light follows it to another month.
  createEffect(() => {
    const { at: today } = now()
    onCleanup(composeOn({ line, box: root, today: () => today }))
  })

  return (
    <div ref={root} class={styles.month} data-state={state()} data-test-id="dashboard-month-line">
      <h2 class={styles.label}>{name()}</h2>
      <div
        class={styles.line}
        ref={line}
        role="img"
        aria-label={label()}
        style={{ '--lit': String(now().at) }}
      >
        <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none" aria-hidden="true">
          <path class={styles.groove} d={LINE_PATH} />
          <path class={styles.base} d={LINE_PATH} />
        </svg>
        {/* The part of the month that has passed, lit as the dot crosses it. */}
        <div class={styles.litWrap} ref={lit} aria-hidden="true">
          <svg class={styles.arc} viewBox="0 0 1000 24" preserveAspectRatio="none">
            <path class={styles.lit} d={LINE_PATH} />
          </svg>
        </div>
        {/* The week marks and the bills' days draw with the line, in one clip. */}
        <div class={styles.marks} aria-hidden="true">
          <For each={WEEK_STARTS.filter((day) => day <= length())}>
            {(day) => <span class={styles.tick} style={{ '--t': String(at(day)) }} />}
          </For>
          <For each={due()}>
            {(d) => (
              <span
                class={styles.due}
                classList={{ [styles.duePast]: d.day <= now().day }}
                style={{ '--t': String(at(d.day)), '--n': String(d.bills.length) }}
                title={DASHBOARD.due({
                  date: formatDate(d.date, 'dayMonth'),
                  bills: formatList(d.bills.map((bill) => bill.name)),
                })}
              />
            )}
          </For>
        </div>
        <Show when={now().at > 0}>
          <span class={styles.today} style={{ '--t': String(now().at) }} aria-hidden="true">
            <span class={styles.dot} ref={dot} />
          </span>
          <span class={styles.dayNum} style={{ '--t': String(now().at) }} aria-hidden="true">
            {now().day}
          </span>
        </Show>
      </div>
    </div>
  )
}
