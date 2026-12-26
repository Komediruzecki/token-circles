/**
 * The month under a date's line: a day to press, the month before and after, any other month and year from
 * the two menus in its head, and the days people mostly mean at its foot.
 *
 * Always six weeks, so that nothing under it moves as the months go by; the days of its neighbours are
 * drawn paler. A keyboard moves by a day and a week with the arrows, to the ends of a week with Home and
 * End, and by a month with Page Up and Page Down (a year with Shift).
 */
import { createEffect, createMemo, createSignal, For, on } from 'solid-js'
import {
  addCalendarMonths,
  addDays,
  daysInMonth,
  shiftMonth,
  weekdayOf,
} from '../../../../shared/calendarMonths'
import { formatDate, monthNames } from '../../../../shared/dateFormat'
import { localToday } from '../../utils/period'
import { weekdayColumn, weekdayNames, weekStart } from '../../utils/weekStart'
import styles from './calendar.module.css'
import { LINE } from './lineForm.messages'
import LineIcon from './lineIcons'

const CELLS = 42

export interface CalendarProps {
  /** The day chosen, YYYY-MM-DD, or ''. */
  value: string
  /** `last` when it was chosen as the month's last day, whichever that is. */
  onChoose: (day: string, last?: boolean) => void
  /**
   * Which days it offers at its foot: ahead for what falls due, behind for what happened, far for what takes
   * months or years.
   */
  looks: 'ahead' | 'behind' | 'far'
  /**
   * It comes again on the same day of every month, and nothing but the day says which. The last day of a
   * month of 30 is only its 30th then, so that one is offered as "Last day" in a month of 31 alone.
   */
  everyMonth?: boolean
  /** Its own days to offer after today, in place of those: a loan's next due dates. */
  days?: readonly string[]
  id: string
  labelledBy: string
  testId?: string
}

const monthOf = (day: string) => day.slice(0, 7)
/** A day that is one press, and whether it is the month's last whichever that is. */
interface QuickDay {
  day: string
  name: string
  last?: boolean
}
const dayMonth = (day: string): QuickDay => ({ day, name: formatDate(day, 'dayMonth') })

/** The days most people mean: the next 1st and 15th and the month's end, today and yesterday, or in a year. */
export function quickDays(
  today: string,
  looks: CalendarProps['looks'],
  everyMonth = false
): QuickDay[] {
  if (looks === 'far')
    return [
      { day: addCalendarMonths(today, 6), name: LINE.halfYear },
      { day: addCalendarMonths(today, 12), name: LINE.oneYear },
      { day: addCalendarMonths(today, 24), name: LINE.twoYears },
    ]
  const now = { day: today, name: LINE.today }
  if (looks === 'behind') return [now, { day: addDays(today, -1), name: LINE.yesterday }]
  const next = (date: number) => {
    const two = String(date).padStart(2, '0')
    const here = `${monthOf(today)}-${two}`
    return here > today ? here : `${shiftMonth(monthOf(today), 1)}-${two}`
  }
  const [year, month] = today.split('-').map(Number)
  const days = daysInMonth(year!, month!)
  const last = `${monthOf(today)}-${days}`
  return [
    now,
    ...[next(1), next(15)].sort().map(dayMonth),
    ...(last === today || (everyMonth && days < 31)
      ? []
      : [{ day: last, name: LINE.lastDay, last: true }]),
  ]
}

export default function Calendar(props: CalendarProps) {
  const today = localToday()
  let grid!: HTMLDivElement
  // The day the arrows are on, which says the month shown too.
  const [at, setAt] = createSignal(props.value || today)
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (value) setAt(value)
      },
      { defer: true }
    )
  )
  const month = createMemo(() => monthOf(at()))
  const cells = createMemo(() => {
    const first = `${month()}-01`
    const start = addDays(first, -weekdayColumn(weekdayOf(first), weekStart()))
    return Array.from({ length: CELLS }, (_, index) => addDays(start, index))
  })
  const weeks = createMemo(() =>
    Array.from({ length: CELLS / 7 }, (_, week) => cells().slice(week * 7, week * 7 + 7))
  )
  const years = createMemo(() => {
    const now = Number(today.slice(0, 4))
    const shown = Number(month().slice(0, 4))
    // A loan began long ago, a mortgage ends long from now.
    const from = Math.min(now - 40, shown - 10)
    const to = Math.max(now + 40, shown + 10)
    return Array.from({ length: to - from + 1 }, (_, index) => from + index)
  })

  /** Another month, on the same day of it as far as it has one. */
  const turn = (months: number) => setAt((day) => addCalendarMonths(day, months))
  const setMonth = (year: number, number: number) => {
    const [shownYear, shownMonth] = month().split('-').map(Number)
    turn((year - shownYear!) * 12 + number - shownMonth!)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const column = weekdayColumn(weekdayOf(at()), weekStart())
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(at(), -1),
      ArrowRight: () => addDays(at(), 1),
      ArrowUp: () => addDays(at(), -7),
      ArrowDown: () => addDays(at(), 7),
      Home: () => addDays(at(), -column),
      End: () => addDays(at(), 6 - column),
      PageUp: () => addCalendarMonths(at(), event.shiftKey ? -12 : -1),
      PageDown: () => addCalendarMonths(at(), event.shiftKey ? 12 : 1),
    }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    setAt(move())
    grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }

  return (
    <div data-test-id={props.testId}>
      <div class={styles.head}>
        <button
          type="button"
          class={styles.turn}
          aria-label={LINE.monthBefore}
          onClick={() => turn(-1)}
        >
          <LineIcon name="previous" />
        </button>
        <span class={styles.month}>
          <select
            class="tc-bare"
            aria-label={LINE.month}
            value={String(Number(month().slice(5)))}
            onChange={(event) => {
              setMonth(Number(month().slice(0, 4)), Number(event.currentTarget.value))
            }}
          >
            <For each={monthNames('long')}>
              {(name, index) => (
                <option
                  value={String(index() + 1)}
                  selected={index() + 1 === Number(month().slice(5))}
                >
                  {name}
                </option>
              )}
            </For>
          </select>
          <select
            class="tc-bare"
            aria-label={LINE.year}
            value={month().slice(0, 4)}
            onChange={(event) => {
              setMonth(Number(event.currentTarget.value), Number(month().slice(5)))
            }}
          >
            <For each={years()}>
              {(year) => (
                <option value={String(year)} selected={year === Number(month().slice(0, 4))}>
                  {year}
                </option>
              )}
            </For>
          </select>
        </span>
        <button
          type="button"
          class={styles.turn}
          aria-label={LINE.monthAfter}
          onClick={() => turn(1)}
        >
          <LineIcon name="next" />
        </button>
      </div>
      <div
        ref={grid}
        id={props.id}
        role="grid"
        aria-labelledby={props.labelledBy}
        onKeyDown={onKeyDown}
      >
        <div role="row" class={styles.week}>
          <For each={weekdayNames(weekStart())}>
            {(name) => (
              <span role="columnheader" class={styles.weekday} aria-label={name}>
                {name.slice(0, 1)}
              </span>
            )}
          </For>
        </div>
        <For each={weeks()}>
          {(week) => (
            <div role="row" class={styles.week}>
              <For each={week}>
                {(day) => (
                  <button
                    type="button"
                    role="gridcell"
                    class={styles.day}
                    classList={{ [styles.beside]: monthOf(day) !== month() }}
                    aria-selected={day === props.value}
                    aria-current={day === today ? 'date' : undefined}
                    aria-label={formatDate(day, 'dayLong')}
                    tabindex={day === at() ? 0 : -1}
                    data-value={day}
                    onClick={() => {
                      props.onChoose(day)
                    }}
                  >
                    <i>{Number(day.slice(8))}</i>
                  </button>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <div class={styles.quick}>
        <For
          each={
            props.days
              ? [
                  { day: today, name: LINE.today },
                  ...props.days.filter((day) => day !== today).map(dayMonth),
                ]
              : quickDays(today, props.looks, props.everyMonth)
          }
        >
          {(quick) => (
            <button
              type="button"
              class={styles.pick}
              onClick={() => {
                props.onChoose(quick.day, quick.last)
              }}
            >
              {quick.name}
            </button>
          )}
        </For>
      </div>
    </div>
  )
}
