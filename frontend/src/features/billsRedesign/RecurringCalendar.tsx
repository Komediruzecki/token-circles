/**
 * Flat Hairline Monthly Calendar for Bills & Subscriptions + CalendarDayDrawer.
 *
 * Fetches /api/bills/calendar?year=Y&month=M and displays theme-safe mini brand/bill
 * icon tiles (<RecurringIconTile size="mini" />) directly inside day cells with zero
 * border-left warning spam. Selecting any scheduled day opens the flat CalendarDayDrawer
 * (420px right slide-over on desktop, keyboard-aware bottom sheet on <= 768px phones)
 * instead of the legacy fixed bottom:10px popover.
 */
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { coveredDate } from '../../../../shared/billSchedule'
import { formatDate, monthName } from '../../../../shared/dateFormat'
import { Writable } from '../../components/WriteGate'
import { apiHouseholdGet, formatCurrency, getLocalCurrency } from '../../core/api'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { gatedSource } from '../../core/pageVisibility'
import { usePeriod } from '../../core/periodStore'
import { useSheetViewport } from '../../core/visualViewport'
import { dialogFocus } from '../../utils/dialogFocus'
import { localToday, toYYYYMM } from '../../utils/period'
import { cellsAfterMonth, weekdayColumn, weekdayNames } from '../../utils/weekStart'
import shell from '../redesignShell/RedesignShell.module.css'
import { BILLS } from './bills.messages'
import { BILLS_CALENDAR } from './billsCalendar.messages'
import styles from './BillsRedesign.module.css'
import { compactDueWords, isRecurringActive } from './clusterRecurringItems'
import { dayMoney } from './dayMoney'
import RecurringIconTile from './RecurringIconTile'
import { wholeMoney } from './RecurringOrbit'
import type { RecurringRecord } from './clusterRecurringItems'

/** One bill on a day of /api/bills/calendar. */
interface CalendarBill {
  id: number
  name: string
  amount: number
  frequency: string
  category_name?: string
  category_color?: string
  category_id?: number | null
  date: string
  paid: boolean
  type: 'bill' | 'subscription'
  is_overdue: boolean
}

/**
 * Whether a calendar date reads paid. Each date says so by its own payment (/api/bills/calendar);
 * the list's paid flag stands in for the bill's current date only, so Mark paid and its undo show
 * at once, before the calendar reads again. It stood in for every date, so paying this week's date
 * of a weekly bill marked last week's paid too.
 */
export function datePaid(
  entry: Pick<CalendarBill, 'date' | 'paid'>,
  live: RecurringRecord | undefined,
  today: string
): boolean {
  if (!live || typeof entry.date !== 'string') return entry.paid
  return entry.date === coveredDate(live, today) ? live.paid : entry.paid
}

/** The month /api/bills/calendar answers with. */
interface CalendarData {
  year: number
  month: number
  monthLabel: string
  firstDow: number
  days: Record<string, CalendarBill[]>
  summary: {
    totalAmount: number
    paidAmount: number
    billCount: number
  }
}

export interface RecurringCalendarProps {
  fullView?: boolean
  bills: readonly RecurringRecord[]
  soonestItemId: number | null
  markingPaid: () => Set<number>
  onMarkPaid: (id: number) => Promise<void>
  onOpenItem: (id: number) => void
  monthlyPaceTotal: number
}

function stepYearMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const zeroBased = month - 1 + delta
  const dt = new Date(year, zeroBased, 1)
  return { year: dt.getFullYear(), month: dt.getMonth() + 1 }
}

function formatDayIso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function useViewportUpTo(px: number) {
  const [narrow, setNarrow] = createSignal(false)
  onMount(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(`(max-width: ${px}px)`)
    const sync = () => setNarrow(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    onCleanup(() => {
      mq.removeEventListener('change', sync)
    })
  })
  return narrow
}

export default function RecurringCalendar(props: RecurringCalendarProps) {
  const state = useAppState()
  const { period } = usePeriod()
  const narrow = useViewportUpTo(768)
  const small = useViewportUpTo(374)
  /** How many characters of a sum a day holds: a seventh of a phone six ("€1,650"), of a small one five. */
  const sumRoom = () => (small() ? 5 : narrow() ? 6 : Infinity)

  const initialYm = () => {
    const [y, m] = toYYYYMM(period()).split('-').map(Number)
    return { year: y!, month: m! }
  }

  const [focusYm, setFocusYm] = createSignal(initialYm())
  const [selectedDay, setSelectedDay] = createSignal<number | null>(null)

  useSheetViewport(() => selectedDay() !== null)

  // Follow global period changes when the user navigates months elsewhere.
  createEffect(() => {
    const next = initialYm()
    setFocusYm((prev) => (prev.year === next.year && prev.month === next.month ? prev : next))
    setSelectedDay(null)
  })

  const [calendarResource] = createResource(
    gatedSource('bills', () => ({
      year: focusYm().year,
      month: focusYm().month,
      v: state.profileVersion,
      bills: entityVersion('bills'),
      categories: entityVersion('categories'),
    })),
    async ({ year, month }) =>
      apiHouseholdGet<CalendarData>(`/api/bills/calendar?year=${year}&month=${month}`)
  )

  const answered = () =>
    calendarResource.state !== 'unresolved' && calendarResource.state !== 'pending'
  const cal = () => (answered() ? calendarResource.latest : undefined)
  const loading = () => calendarResource.loading && !cal()

  const monthLabel = createMemo(() => {
    // Written here, not read off the answer: that one keeps the language it was asked in.
    const { year, month } = cal() ?? focusYm()
    return formatDate(new Date(year, month - 1, 1), 'monthLong')
  })

  const monthShort = createMemo(() => monthName(focusYm().month, 'long'))

  const daysArray = createMemo(() => {
    const data = cal()
    if (!data) return []
    const lastDay = new Date(data.year, data.month, 0).getDate()
    return Array.from({ length: lastDay }, (_, idx) => idx + 1)
  })

  const todayParts = createMemo(() => {
    const [y, m, d] = localToday().split('-').map(Number)
    return { year: y!, month: m!, day: d! }
  })

  const isToday = (day: number) => {
    const t = todayParts()
    return day === t.day && focusYm().month === t.month && focusYm().year === t.year
  }

  // The list's bills, for the paid flag of each one's current date (datePaid) and its profile.
  const billsById = createMemo(() => {
    const map = new Map<number, RecurringRecord>()
    for (const b of props.bills) map.set(b.id, b)
    return map
  })
  /** The profile that owns a day's bill, from the list: Pay goes there, and only where it may. */
  const profileOf = (id: number): number | null => billsById().get(id)?.profile_id ?? null

  const dayItems = (day: number): CalendarBill[] => {
    const raw = cal()?.days[String(day)] ?? []
    const lookup = billsById()
    const today = localToday()
    return raw.map((entry) => ({ ...entry, paid: datePaid(entry, lookup.get(entry.id), today) }))
  }

  const selectedDayBills = createMemo(() => {
    const d = selectedDay()
    if (d === null) return []
    return dayItems(d)
  })

  const selectedDayTotal = createMemo(() =>
    selectedDayBills().reduce((sum, item) => sum + item.amount, 0)
  )

  const selectedDayDateLabel = createMemo(() => {
    const d = selectedDay()
    if (d === null) return ''
    return formatDate(formatDayIso(focusYm().year, focusYm().month, d))
  })

  const upcomingStripItems = createMemo(() => {
    const today = localToday()
    return [...props.bills]
      .filter((b) => isRecurringActive(b) && !b.paid)
      .sort((a, b) => (a.next_due_date || a.due_date).localeCompare(b.next_due_date || b.due_date))
      .slice(0, 5)
      .map((item) => ({
        item,
        dateLabel: formatDate(item.next_due_date || item.due_date, 'dayMonth'),
        due: compactDueWords(item, today),
      }))
  })

  const stepMonth = (delta: number) => {
    setFocusYm((cur) => stepYearMonth(cur.year, cur.month, delta))
    setSelectedDay(null)
  }

  const paidCount = createMemo(() => {
    const data = cal()
    if (!data) return 0
    let count = 0
    const lookup = billsById()
    const today = localToday()
    for (const list of Object.values(data.days)) {
      for (const entry of list) {
        if (datePaid(entry, lookup.get(entry.id), today)) count += 1
      }
    }
    return count
  })

  /** Its category, or which of the two it is. */
  const kindOf = (entry: CalendarBill) =>
    entry.category_name || (entry.type === 'subscription' ? BILLS.subscription : BILLS.regularBill)

  const maxIconsPerCell = () => (props.fullView ? 4 : 3)

  return (
    <section
      class={`${shell.card} ${props.fullView ? `${shell.c12} ${styles.calFullView}` : shell.c5}`}
      data-test-id="bills-calendar-card"
    >
      <div class={styles.calHeaderRow}>
        <h2 class={shell.cardTitle}>{props.fullView ? BILLS_CALENDAR.title : monthLabel()}</h2>
        <div class={styles.calStepper} role="group" aria-label={BILLS_CALENDAR.navigation}>
          <button
            type="button"
            class={styles.calStepBtn}
            data-read-only-ok="true"
            data-test-id="cal-prev-month"
            aria-label={BILLS_CALENDAR.previous}
            onClick={() => {
              stepMonth(-1)
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span class={styles.calMonthName} data-test-id="cal-month-label">
            {props.fullView ? monthLabel() : monthShort()}
          </span>
          <button
            type="button"
            class={styles.calStepBtn}
            data-read-only-ok="true"
            data-test-id="cal-next-month"
            aria-label={BILLS_CALENDAR.next}
            onClick={() => {
              stepMonth(1)
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile horizontal upcoming strip (clickable <div> chips stay clear of bottom-right FAB) */}
      <Show when={upcomingStripItems().length > 0}>
        <div
          class={styles.mobileUpcomingStrip}
          aria-label={BILLS_CALENDAR.nextDue}
          data-test-id="mobile-upcoming-strip"
        >
          <For each={upcomingStripItems()}>
            {({ item, dateLabel }) => (
              <div
                class={styles.upChip}
                data-test-id={`upcoming-chip-${item.id}`}
                onClick={() => {
                  props.onOpenItem(item.id)
                }}
              >
                <RecurringIconTile item={item} size="mini" />
                <span class={styles.upChipCopy}>
                  <span class={styles.upChipDate}>{dateLabel}</span>
                  <span class={styles.upChipAmt}>
                    {formatCurrency(item.amount, getLocalCurrency())}
                  </span>
                </span>
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={loading()}>
        <div class={styles.calLoading} data-test-id="bill-calendar-loading">
          {BILLS_CALENDAR.loading}
        </div>
      </Show>

      <Show when={cal()}>
        {(data) => (
          <>
            <div class={styles.calGrid} data-test-id="bill-calendar-grid">
              <For each={weekdayNames()}>{(dow) => <div class={styles.calDow}>{dow}</div>}</For>

              {Array.from({ length: weekdayColumn(data().firstDow) }, () => (
                <div class={`${styles.calCell} ${styles.calCellEmpty}`} aria-hidden="true" />
              ))}

              <For each={daysArray()}>
                {(day) => {
                  const list = () => dayItems(day)
                  const daySum = () => list().reduce((sum, item) => sum + item.amount, 0)
                  const hasSoonest = () =>
                    props.soonestItemId !== null &&
                    list().some((item) => item.id === props.soonestItemId && !item.paid)
                  const isSel = () => selectedDay() === day

                  const cellInner = () => (
                    <>
                      <div class={styles.calDayTop}>
                        <span class={styles.calDayNum}>{day}</span>
                        <Show
                          when={hasSoonest()}
                          fallback={
                            <Show when={daySum() > 0}>
                              <span class={styles.calDayTotal} data-day-sum="">
                                {dayMoney(daySum(), sumRoom())}
                              </span>
                            </Show>
                          }
                        >
                          <span class={styles.calSoonTag}>{BILLS_CALENDAR.soonest}</span>
                        </Show>
                      </div>
                      <Show when={list().length > 0}>
                        <span class={styles.calLight} aria-hidden="true" />
                        <div class={styles.calIcons}>
                          <For each={list().slice(0, maxIconsPerCell())}>
                            {(entry) => (
                              <RecurringIconTile
                                item={{ name: entry.name, type: entry.type }}
                                size="mini"
                                paid={entry.paid}
                                title={entry.name}
                              />
                            )}
                          </For>
                          <Show when={list().length > maxIconsPerCell()}>
                            <span class={styles.calMoreCount}>
                              +{list().length - maxIconsPerCell()}
                            </span>
                          </Show>
                        </div>
                      </Show>
                    </>
                  )

                  // On desktop (> 768px) interactive day cells are native <button> elements; on
                  // narrow phone screens (<= 768px) Friday/Saturday columns share the right edge
                  // with OrbitAdd, so tappable <div> cells keep tap inspection working while
                  // preventing FAB scroll-sweep collisions.
                  return (
                    <Show
                      when={list().length > 0 && !narrow()}
                      fallback={
                        <div
                          class={styles.calCell}
                          classList={{
                            [styles.calCellInteractive]: list().length > 0,
                            [styles.calCellToday]: isToday(day),
                            [styles.calCellSelected]: isSel(),
                          }}
                          data-test-id={list().length > 0 ? `cal-day-${day}` : undefined}
                          onClick={() => {
                            if (list().length > 0) setSelectedDay(day)
                          }}
                        >
                          {cellInner()}
                        </div>
                      }
                    >
                      <button
                        type="button"
                        class={`${styles.calCell} ${styles.calCellInteractive}`}
                        classList={{
                          [styles.calCellToday]: isToday(day),
                          [styles.calCellSelected]: isSel(),
                        }}
                        data-read-only-ok="true"
                        data-test-id={`cal-day-${day}`}
                        aria-label={BILLS_CALENDAR.day(list().length, {
                          month: monthLabel(),
                          day: String(day),
                        })}
                        onClick={() => setSelectedDay(day)}
                      >
                        {cellInner()}
                      </button>
                    </Show>
                  )
                }}
              </For>

              {Array.from(
                { length: cellsAfterMonth(weekdayColumn(data().firstDow), daysArray().length) },
                () => (
                  <div class={`${styles.calCell} ${styles.calCellEmpty}`} aria-hidden="true" />
                )
              )}
            </div>

            <div class={styles.calFoot}>
              <span>
                {BILLS_CALENDAR.scheduled(data().summary.billCount, {
                  paid: BILLS_CALENDAR.paidOfThem(paidCount()),
                })}
              </span>
              <span class={styles.tabular}>
                {BILLS_CALENDAR.pace({ amount: wholeMoney(props.monthlyPaceTotal) })}
              </span>
            </div>
          </>
        )}
      </Show>

      {/* Flat CalendarDayDrawer (replaces legacy fixed bottom:10px popover) */}
      <Show when={selectedDay() !== null && selectedDayBills().length > 0}>
        <div
          class={styles.overlay}
          data-test-id="calendar-day-drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDay(null)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setSelectedDay(null) })
            }}
            class={styles.sheet}
            data-side-sheet=""
            role="dialog"
            aria-modal="true"
            aria-labelledby="calendar-day-drawer-title"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.sheetHandle} aria-hidden="true" />
            <div class={styles.drawerHead}>
              <div class={styles.drawerIdentity}>
                <h2 id="calendar-day-drawer-title" class={styles.drawerTitle}>
                  {selectedDayDateLabel()}
                </h2>
                <div class={styles.drawerSub}>
                  {BILLS_CALENDAR.dayTotal(selectedDayBills().length, {
                    amount: formatCurrency(selectedDayTotal(), getLocalCurrency()),
                  })}
                </div>
              </div>
              <button
                type="button"
                class={styles.drawerClose}
                data-read-only-ok="true"
                data-test-id="calendar-day-drawer-close"
                aria-label={BILLS_CALENDAR.closeDay}
                onClick={() => setSelectedDay(null)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <div class={styles.dayDrawerList}>
              <For each={selectedDayBills()}>
                {(entry) => (
                  <div class={styles.dayDrawerRow} data-test-id={`day-drawer-item-${entry.id}`}>
                    <div
                      class={styles.dayDrawerLeft}
                      onClick={() => {
                        setSelectedDay(null)
                        props.onOpenItem(entry.id)
                      }}
                    >
                      <RecurringIconTile
                        item={{ name: entry.name, type: entry.type }}
                        size="sm"
                        paid={entry.paid}
                      />
                      <div class={styles.dayDrawerCopy}>
                        <button
                          type="button"
                          class={styles.rowOpenBtn}
                          data-read-only-ok="true"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedDay(null)
                            props.onOpenItem(entry.id)
                          }}
                        >
                          {entry.name}
                        </button>
                        <div class={styles.rowMeta}>
                          {!entry.paid && entry.is_overdue
                            ? BILLS_CALENDAR.overdue({ kind: kindOf(entry) })
                            : kindOf(entry)}
                        </div>
                      </div>
                    </div>
                    <div class={styles.dayDrawerRight}>
                      <span class={styles.dayDrawerAmt}>
                        {formatCurrency(entry.amount, getLocalCurrency())}
                      </span>
                      <Show
                        when={!entry.paid}
                        fallback={<span class={styles.paidPill}>{BILLS_CALENDAR.paid}</span>}
                      >
                        <Writable profileId={profileOf(entry.id)}>
                          <button
                            type="button"
                            class={styles.quickPayBtn}
                            data-test-id={`day-drawer-pay-${entry.id}`}
                            disabled={props.markingPaid().has(entry.id)}
                            onClick={() => void props.onMarkPaid(entry.id)}
                          >
                            {props.markingPaid().has(entry.id)
                              ? BILLS_CALENDAR.paying
                              : BILLS_CALENDAR.pay}
                          </button>
                        </Writable>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </div>
      </Show>
    </section>
  )
}
