import { createMemo, createSignal, For, Show } from 'solid-js'
import { daysInMonth } from '../../../../shared/calendarMonths'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { isoDate, localToday } from '../../utils/period'
import { weekdayColumn, weekdayNames } from '../../utils/weekStart'
import ChartFrame from './ChartFrame'
import { CHARTS } from './charts.messages'
import styles from './charts.module.css'
import ChartTooltip from './ChartTooltip'
import { formatAxisAmount, formatTooltipAmount } from './scales'

export interface HeatDay {
  /** ISO date 'YYYY-MM-DD'. */
  date: string
  amount: number
}

export interface HeatGridProps {
  /** One-sentence description used as the chart's accessible name. */
  sentence: string
  mode: 'year' | 'month'
  year: number
  /** 0-based month (0 = Jan, 11 = Dec), required when mode === 'month'. */
  month?: number
  days: readonly HeatDay[]
  /** Wall-clock today ('YYYY-MM-DD'); days after this are rendered blank. Defaults to localToday(). */
  today?: string
  testId?: string
  onDaySelect?: (day: HeatDay) => void
}

/** The year grid names every other row: Mon, Wed and Fri, whichever row each falls in. */
const namedRows = () => new Set([1, 3, 5].map((weekday) => weekdayColumn(weekday)))

function intensityLevel(amount: number, maxAmount: number): 0 | 1 | 2 | 3 | 4 {
  if (amount <= 0 || maxAmount <= 0) return 0
  const ratio = amount / maxAmount
  if (ratio <= 0.25) return 1
  if (ratio <= 0.5) return 2
  if (ratio <= 0.75) return 3
  return 4
}

function levelClass(level: 0 | 1 | 2 | 3 | 4): string {
  if (level === 1) return styles.heatLevel1
  if (level === 2) return styles.heatLevel2
  if (level === 3) return styles.heatLevel3
  if (level === 4) return styles.heatLevel4
  return styles.heatLevel0
}

export default function HeatGrid(props: HeatGridProps) {
  const todayIso = () => props.today ?? localToday()
  const [hovered, setHovered] = createSignal<{
    date: string
    amount: number
    xPercent: number
    yPercent: number
  } | null>(null)

  const amountByDate = createMemo(() => {
    const map = new Map<string, number>()
    for (const d of props.days) {
      map.set(d.date.slice(0, 10), (map.get(d.date.slice(0, 10)) ?? 0) + d.amount)
    }
    return map
  })

  const maxAmount = createMemo(() => {
    let max = 0
    for (const [date, amount] of amountByDate()) {
      if (date <= todayIso() && amount > max) max = amount
    }
    return max
  })

  /** Single-month cells from the week's first day (weekStart): leading nulls align day 1. */
  const monthCells = createMemo(() => {
    if (props.mode !== 'month') return []
    const m = props.month ?? 0
    const first = new Date(props.year, m, 1)
    const leadingBlanks = weekdayColumn(first.getDay())
    const totalDays = new Date(props.year, m + 1, 0).getDate()
    const cells: Array<{ day: number; iso: string; amount: number; future: boolean } | null> = []
    for (let i = 0; i < leadingBlanks; i++) cells.push(null)
    const today = todayIso()
    for (let d = 1; d <= totalDays; d++) {
      const iso = isoDate(new Date(props.year, m, d))
      const future = iso > today
      cells.push({
        day: d,
        iso,
        amount: future ? 0 : (amountByDate().get(iso) ?? 0),
        future,
      })
    }
    return cells
  })

  /** Full-year 53-week columns (the week's first day in row 0) plus month label column map. */
  const yearGrid = createMemo(() => {
    if (props.mode !== 'year') {
      return {
        cells: [] as Array<{ iso: string; amount: number; future: boolean } | null>,
        monthAtCol: new Map<number, string>(),
      }
    }
    const jan1 = new Date(props.year, 0, 1)
    const leadingBlanks = weekdayColumn(jan1.getDay())
    const totalDays = daysInMonth(props.year, 2) === 29 ? 366 : 365
    const totalSlots = 53 * 7
    const cells: Array<{ iso: string; amount: number; future: boolean } | null> = []
    const monthAtCol = new Map<number, string>()
    const seenMonths = new Set<number>()
    const today = todayIso()

    for (let i = 0; i < totalSlots; i++) {
      const dayIndex = i - leadingBlanks
      if (dayIndex < 0 || dayIndex >= totalDays) {
        cells.push(null)
        continue
      }
      const d = new Date(props.year, 0, 1 + dayIndex)
      const col = Math.floor(i / 7)
      const monthIdx = d.getMonth()
      if (!seenMonths.has(monthIdx)) {
        seenMonths.add(monthIdx)
        monthAtCol.set(col, monthName(monthIdx + 1))
      }
      const iso = isoDate(d)
      const future = iso > today
      cells.push({
        iso,
        amount: future ? 0 : (amountByDate().get(iso) ?? 0),
        future,
      })
    }
    return { cells, monthAtCol }
  })

  const showCellTip = (date: string, amount: number, xPercent: number, yPercent: number) => {
    setHovered({ date, amount, xPercent, yPercent })
  }

  return (
    <ChartFrame sentence={props.sentence} testId={props.testId}>
      <div
        class={styles.heatWrap}
        onMouseLeave={() => {
          setHovered(null)
        }}
      >
        <Show when={props.mode === 'year'}>
          <div class={styles.heatLegend} data-test-id="heat-grid-scale">
            <span>{formatAxisAmount(0)}</span>
            <span class={styles.heatLegendSwatches} aria-hidden="true">
              <span class={`${styles.heatSwatch} ${styles.heatLevel0}`} />
              <span class={`${styles.heatSwatch} ${styles.heatLevel1}`} />
              <span class={`${styles.heatSwatch} ${styles.heatLevel2}`} />
              <span class={`${styles.heatSwatch} ${styles.heatLevel3}`} />
              <span class={`${styles.heatSwatch} ${styles.heatLevel4}`} />
            </span>
            <span>
              {maxAmount() > 0 ? `${formatAxisAmount(maxAmount())}+` : formatAxisAmount(0)}
            </span>
          </div>

          <div class={styles.heatYearMonths} aria-hidden="true">
            <span />
            <For each={Array.from({ length: 53 }, (_, i) => i)}>
              {(col) => <span>{yearGrid().monthAtCol.get(col) ?? ''}</span>}
            </For>
          </div>

          <div class={styles.heatYearGrid}>
            <For each={[0, 1, 2, 3, 4, 5, 6]}>
              {(row) => (
                <span class={styles.heatDayLabel} aria-hidden="true">
                  {namedRows().has(row) ? weekdayNames()[row] : ''}
                </span>
              )}
            </For>
            <For each={yearGrid().cells}>
              {(cell, idx) => (
                <Show
                  when={cell}
                  fallback={<span class={styles.heatEmptySlot} aria-hidden="true" />}
                >
                  {(day) => {
                    const level = () => intensityLevel(day().amount, maxAmount())
                    const col = () => Math.floor(idx() / 7)
                    const row = () => idx() % 7
                    return (
                      <button
                        type="button"
                        disabled={day().future}
                        class={`${styles.heatCell} ${day().future ? styles.heatFuture : levelClass(level())}`}
                        classList={{ [styles.heatToday]: day().iso === todayIso() }}
                        data-date={day().iso}
                        data-future={day().future ? 'true' : undefined}
                        aria-label={
                          day().future
                            ? CHARTS.futureDay({ date: formatDate(day().iso) })
                            : `${formatDate(day().iso)}: ${formatTooltipAmount(day().amount)}`
                        }
                        onMouseEnter={() => {
                          if (!day().future) {
                            showCellTip(
                              day().iso,
                              day().amount,
                              ((col() + 1) / 54) * 100,
                              ((row() + 1) / 7) * 80 + 15
                            )
                          }
                        }}
                        onFocus={() => {
                          if (!day().future) {
                            showCellTip(
                              day().iso,
                              day().amount,
                              ((col() + 1) / 54) * 100,
                              ((row() + 1) / 7) * 80 + 15
                            )
                          }
                        }}
                        onBlur={() => {
                          setHovered(null)
                        }}
                        onClick={() => {
                          if (!day().future)
                            props.onDaySelect?.({ date: day().iso, amount: day().amount })
                        }}
                      />
                    )
                  }}
                </Show>
              )}
            </For>
          </div>
        </Show>

        <Show when={props.mode === 'month'}>
          <div class={styles.heatMonthHead} aria-hidden="true">
            <For each={weekdayNames()}>{(w) => <span>{w}</span>}</For>
          </div>
          <div class={styles.heatMonthGrid}>
            <For each={monthCells()}>
              {(cell, idx) => (
                <Show
                  when={cell}
                  fallback={
                    <span
                      class={styles.heatEmptySlot}
                      data-test-id="heat-month-blank"
                      aria-hidden="true"
                    />
                  }
                >
                  {(day) => {
                    const level = () => intensityLevel(day().amount, maxAmount())
                    const col = () => idx() % 7
                    const row = () => Math.floor(idx() / 7)
                    return (
                      <button
                        type="button"
                        disabled={day().future}
                        class={`${styles.heatCell} ${styles.heatMonthCell} ${day().future ? styles.heatFuture : levelClass(level())}`}
                        classList={{ [styles.heatToday]: day().iso === todayIso() }}
                        data-date={day().iso}
                        data-day={day().day}
                        data-weekday={col()}
                        data-future={day().future ? 'true' : undefined}
                        aria-label={
                          day().future
                            ? CHARTS.futureDay({ date: formatDate(day().iso) })
                            : `${formatDate(day().iso)}: ${formatTooltipAmount(day().amount)}`
                        }
                        onMouseEnter={() => {
                          if (!day().future) {
                            showCellTip(
                              day().iso,
                              day().amount,
                              ((col() + 0.5) / 7) * 100,
                              ((row() + 1) / 6) * 80 + 15
                            )
                          }
                        }}
                        onFocus={() => {
                          if (!day().future) {
                            showCellTip(
                              day().iso,
                              day().amount,
                              ((col() + 0.5) / 7) * 100,
                              ((row() + 1) / 6) * 80 + 15
                            )
                          }
                        }}
                        onBlur={() => {
                          setHovered(null)
                        }}
                        onClick={() => {
                          if (!day().future)
                            props.onDaySelect?.({ date: day().iso, amount: day().amount })
                        }}
                      >
                        {day().day}
                      </button>
                    )
                  }}
                </Show>
              )}
            </For>
          </div>
        </Show>
      </div>

      <ChartTooltip
        visible={hovered() !== null}
        xPercent={hovered()?.xPercent ?? 50}
        yPercent={hovered()?.yPercent ?? 30}
        title={hovered() ? formatDate(hovered()!.date) : ''}
        entries={hovered() ? [{ label: CHARTS.spent, amount: hovered()!.amount }] : []}
      />
    </ChartFrame>
  )
}
