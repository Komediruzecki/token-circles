/**
 * The way into the tick list from the page: an offer until the person has looked at it once, then a
 * row that says what counts.
 */
import { createMemo, Match, Show, Switch } from 'solid-js'
import { pickOf } from '../../../../shared/carCosts/entries'
import { slots, withSlots } from '../../core/richText'
import { writeNumber } from '../../core/typedNumber'
import styles from './CarCosts.module.css'
import { CAR_FOUND } from './carFound.messages'
import { whole } from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { tickedOf } from './foundWords'
import { Chevron } from './icons'
import type { CarPlan } from '../../../../shared/carCosts/plan'
import type { Found } from './foundWords'

export default function FoundRow(props: {
  found: Found
  plan: CarPlan
  currency: string
  /** The button that opens the list, whichever of the two stands there. */
  buttonRef: (el: HTMLButtonElement) => void
}) {
  /** Looked at once: from then on nothing is offered, only counted. */
  const checked = () => props.plan.picks.some((pick) => pick.from !== 'loan')
  const fresh = createMemo(() =>
    props.found.rows.filter((row) => row.tick && !pickOf(props.plan.picks, row))
  )
  const offer = createMemo(() => tickedOf(fresh(), props.plan, (row) => row.part))
  const used = createMemo(() =>
    tickedOf(props.found.rows, props.plan, (row) => pickOf(props.plan.picks, row)?.part ?? null)
  )
  const anything = () => {
    const { groups, bills, loans } = props.found.entries
    return groups.length > 0 || bills.length > 0 || loans.length > 0
  }

  const line = () => {
    const { rows } = used()
    const months = props.found.entries.months.length
    return [
      rows === 0 ? CAR_FOUND.nothingTicked : CAR_FOUND.ticked(rows, { n: writeNumber(rows) }),
      rows > 0 && months > 0 ? CAR_FOUND.months(months) : '',
      checked() && fresh().length > 0
        ? CAR_FOUND.fresh(fresh().length, { n: writeNumber(fresh().length) })
        : '',
    ]
      .filter(Boolean)
      .join(', ')
  }

  /** "3 things in your entries look like this car’s, €120 a month and a loan." */
  const offered = () => {
    const { rows, month, loan } = offer()
    if (month === 0) return loan ? CAR_FOUND.offerLoan({ loan: loan.name }) : CAR_FOUND.offerUnnamed
    const say = loan ? CAR_FOUND.offerAndLoan : CAR_FOUND.offer
    return withSlots(say(rows, { n: writeNumber(rows), ...slots('amount') }), {
      amount: () => <b>{CAR_WORDS.aMonth({ amount: whole(month, props.currency) })}</b>,
    })
  }

  return (
    <Switch>
      <Match when={!checked() && offer().rows > 0}>
        <section class={styles.offer} data-test-id="car-offer">
          <p>{offered()}</p>
          <button
            ref={(el) => {
              props.buttonRef(el)
            }}
            type="button"
            class={styles.solid}
            data-read-only-ok=""
            data-test-id="car-found-open"
            onClick={() => {
              props.found.openList()
            }}
          >
            {CAR_FOUND.check(offer().rows)}
          </button>
        </section>
      </Match>
      <Match when={anything()}>
        <button
          ref={(el) => {
            props.buttonRef(el)
          }}
          type="button"
          class={`${styles.row} ${styles.foundRow}`}
          data-read-only-ok=""
          data-test-id="car-found-open"
          onClick={() => {
            props.found.openList()
          }}
        >
          <span class={styles.rowName}>
            {CAR_FOUND.fromEntries}
            <small>{line()}</small>
          </span>
          <Show when={used().rows > 0}>
            <span class={styles.rowAmount}>
              {used().month > 0 ? whole(used().month, props.currency) : used().loan?.name}
              <Show when={used().month > 0 && used().loan}>
                {(loan) => <small>{CAR_FOUND.andLoan({ loan: loan().name })}</small>}
              </Show>
            </span>
          </Show>
          <Chevron />
        </button>
      </Match>
    </Switch>
  )
}
