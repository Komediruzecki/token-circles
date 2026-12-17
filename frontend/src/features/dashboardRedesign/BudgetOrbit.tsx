import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatCurrency, formatDate, getLocalCurrency } from '../../core/api'
import styles from './BudgetOrbit.module.css'

export interface OrbitBillDot {
  id: number | string
  name: string
  amount: number
  /** 1-based day of month (1..daysInMonth). */
  day: number
  /** ISO date YYYY-MM-DD. */
  dueDate: string
  /** True only for the single soonest urgent bill in the view. */
  warm?: boolean
}

export interface BudgetOrbitProps {
  spent: number
  budget: number
  dayOfMonth: number
  daysInMonth: number
  monthLabel: string
  bills: readonly OrbitBillDot[]
  animateDraw?: boolean
  /**
   * Open a bill's dot in the editor. A dot looked like a button and did nothing when pressed;
   * given this, a click, Enter or Space opens it. Answer false for a dot that does not open.
   */
  opensBill?: (id: OrbitBillDot['id']) => boolean
  onOpenBill?: (id: OrbitBillDot['id']) => void
}

const CX = 120
const CY = 120
const OUTER_R = 102
const INNER_R = 82
const INNER_CIRC = 2 * Math.PI * INNER_R

const money = (amount: number) => formatCurrency(amount, getLocalCurrency())
const wholeMoney = (amount: number) =>
  formatCurrency(Math.round(amount), getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')

function polarPoint(radius: number, fraction: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, fraction))
  const angle = clamped * Math.PI * 2 - Math.PI / 2
  return {
    x: CX + radius * Math.cos(angle),
    y: CY + radius * Math.sin(angle),
  }
}

export default function BudgetOrbit(props: BudgetOrbitProps) {
  const [focusedMarker, setFocusedMarker] = createSignal<string | null>(null)

  const hasBudget = () => props.budget > 0
  const isOver = () => hasBudget() && props.spent > props.budget
  const remaining = () => props.budget - props.spent
  const share = () => (hasBudget() ? Math.min(1, Math.max(0, props.spent / props.budget)) : 0)
  const arcOffset = () => INNER_CIRC * (1 - share())

  const dayTicks = createMemo(() => {
    const total = Math.max(1, props.daysInMonth)
    return Array.from({ length: total }, (_, i) => {
      const day = i + 1
      return {
        day,
        pos: polarPoint(OUTER_R, day / total),
      }
    })
  })

  const todayPoint = createMemo(() => {
    const frac = Math.min(1, Math.max(0, props.dayOfMonth / Math.max(1, props.daysInMonth)))
    return polarPoint(OUTER_R, frac)
  })

  const billMarkers = createMemo(() =>
    props.bills.map((bill) => {
      const frac = Math.min(1, Math.max(0, bill.day / Math.max(1, props.daysInMonth)))
      return {
        ...bill,
        pos: polarPoint(OUTER_R, frac),
      }
    })
  )

  const nextBill = createMemo(() => {
    const upcoming = [...props.bills]
      .filter((b) => b.day >= props.dayOfMonth)
      .sort((a, b) => a.day - b.day)
    return upcoming[0] ?? props.bills[0] ?? null
  })

  const centerPrimary = () => {
    if (!hasBudget()) return wholeMoney(props.spent)
    if (isOver()) return `${wholeMoney(Math.abs(remaining()))} over`
    return wholeMoney(remaining())
  }

  const centerSub = () => {
    if (!hasBudget()) return 'spent so far'
    if (isOver()) return `${wholeMoney(props.spent)} of ${wholeMoney(props.budget)}`
    return `left of ${wholeMoney(props.budget)}`
  }

  const centerDay = () => `Day ${props.dayOfMonth} of ${props.daysInMonth}`

  const textEquivalent = createMemo(() => {
    const bill = nextBill()
    const billPart = bill
      ? `Next bill: ${bill.name} (${money(bill.amount)}) on ${formatDate(bill.dueDate)}.`
      : 'No bills due this month.'
    if (!hasBudget()) {
      return `Spent ${money(props.spent)} in ${props.monthLabel} with no monthly budget set, day ${props.dayOfMonth} of ${props.daysInMonth}. ${billPart}`
    }
    const status = isOver()
      ? `${money(Math.abs(remaining()))} over budget`
      : `${money(remaining())} remaining`
    return `Spent ${money(props.spent)} of ${money(props.budget)} budget (${status}) on day ${props.dayOfMonth} of ${props.daysInMonth} in ${props.monthLabel}. ${billPart}`
  })

  return (
    <div class={styles.wrap} data-test-id="budget-orbit">
      <div class={styles.svgWrap}>
        <svg
          class={styles.svg}
          viewBox="0 0 240 240"
          role="img"
          aria-label={textEquivalent()}
          data-test-id="budget-orbit-svg"
        >
          <circle cx={CX} cy={CY} r={OUTER_R} class={styles.outerTrack} />

          <For each={dayTicks()}>
            {(tick) => (
              <circle
                cx={tick.pos.x}
                cy={tick.pos.y}
                r={tick.day <= props.dayOfMonth ? 1.8 : 1.2}
                class={tick.day <= props.dayOfMonth ? styles.dayTickPast : styles.dayTickFuture}
                aria-hidden="true"
              />
            )}
          </For>

          <Show when={hasBudget()}>
            <circle cx={CX} cy={CY} r={INNER_R} class={styles.innerTrack} />
            <circle
              cx={CX}
              cy={CY}
              r={INNER_R}
              class={
                props.animateDraw ? `${styles.innerArc} ${styles.innerArcDraw}` : styles.innerArc
              }
              stroke-dasharray={INNER_CIRC.toFixed(1)}
              stroke-dashoffset={arcOffset().toFixed(1)}
              transform={`rotate(-90 ${CX} ${CY})`}
              style={{
                '--orbit-circ': INNER_CIRC.toFixed(1),
                '--orbit-offset': arcOffset().toFixed(1),
              }}
              data-test-id="budget-orbit-arc"
            />
          </Show>

          <g
            class={styles.billGroup}
            role="button"
            tabIndex={0}
            aria-label={`Today: day ${props.dayOfMonth} of ${props.daysInMonth}`}
            data-test-id="budget-orbit-today"
            onMouseEnter={() => {
              setFocusedMarker(`Day ${props.dayOfMonth} of ${props.daysInMonth}`)
            }}
            onMouseLeave={() => {
              setFocusedMarker(null)
            }}
            onFocus={() => {
              setFocusedMarker(`Day ${props.dayOfMonth} of ${props.daysInMonth}`)
            }}
            onBlur={() => {
              setFocusedMarker(null)
            }}
          >
            <circle cx={todayPoint().x} cy={todayPoint().y} r={12} class={styles.billHit} />
            <circle cx={todayPoint().x} cy={todayPoint().y} r={5} class={styles.todayDot} />
          </g>

          <For each={billMarkers()}>
            {(bill) => {
              const label = `${bill.name} · ${money(bill.amount)} · ${formatDate(bill.dueDate)}`
              return (
                <g
                  class={styles.billGroup}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  data-test-id={`budget-orbit-bill-${bill.id}`}
                  data-warm-touch={bill.warm ? 'true' : undefined}
                  aria-haspopup={props.opensBill?.(bill.id) ? 'dialog' : undefined}
                  onClick={() => {
                    if (props.opensBill?.(bill.id)) props.onOpenBill?.(bill.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    if (!props.opensBill?.(bill.id)) return
                    e.preventDefault()
                    props.onOpenBill?.(bill.id)
                  }}
                  onMouseEnter={() => {
                    setFocusedMarker(label)
                  }}
                  onMouseLeave={() => {
                    setFocusedMarker(null)
                  }}
                  onFocus={() => {
                    setFocusedMarker(label)
                  }}
                  onBlur={() => {
                    setFocusedMarker(null)
                  }}
                >
                  <circle cx={bill.pos.x} cy={bill.pos.y} r={12} class={styles.billHit} />
                  <circle
                    cx={bill.pos.x}
                    cy={bill.pos.y}
                    r={4.5}
                    class={bill.warm ? styles.billDotWarm : styles.billDot}
                  />
                </g>
              )
            }}
          </For>

          <text
            x={CX}
            y={CY - 8}
            text-anchor="middle"
            class={isOver() ? `${styles.centerValue} ${styles.centerOver}` : styles.centerValue}
            data-test-id="budget-orbit-primary"
          >
            {centerPrimary()}
          </text>
          <text x={CX} y={CY + 12} text-anchor="middle" class={styles.centerSub}>
            {centerSub()}
          </text>
          <text x={CX} y={CY + 28} text-anchor="middle" class={styles.centerDay}>
            {centerDay()}
          </text>
        </svg>
      </div>

      <div class={styles.markerNote} aria-live="polite">
        <Show
          when={focusedMarker()}
          fallback={
            <Show
              when={nextBill()}
              fallback={
                <span>
                  Day {props.dayOfMonth} of {props.daysInMonth}
                </span>
              }
            >
              {(bill) => (
                <span>
                  Next: <span class={styles.markerStrong}>{bill().name}</span> (
                  {formatDate(bill().dueDate)})
                </span>
              )}
            </Show>
          }
        >
          {(note) => <span class={styles.markerStrong}>{note()}</span>}
        </Show>
      </div>

      <p class={styles.srOnly} data-test-id="budget-orbit-summary">
        {textEquivalent()}
      </p>
    </div>
  )
}
