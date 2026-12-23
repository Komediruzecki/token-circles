/**
 * The way into the tick list from the page: an offer until the person has looked at it once, then a
 * row that says what counts.
 */
import { createMemo, Match, Show, Switch } from 'solid-js'
import { pickOf } from '../../../../shared/carCosts/entries'
import { writeNumber } from '../../core/typedNumber'
import styles from './CarCosts.module.css'
import { whole } from './carWords'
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

  const money = (units: number) => `${whole(units, props.currency)} a month`
  const line = () => {
    const { rows } = used()
    const months = props.found.entries.months.length
    return [
      rows === 0 ? 'Nothing ticked' : `${writeNumber(rows)} ticked`,
      rows > 0 && months > 0 ? `${months} ${months === 1 ? 'month' : 'months'}` : '',
      checked() && fresh().length > 0 ? `${writeNumber(fresh().length)} new` : '',
    ]
      .filter(Boolean)
      .join(', ')
  }

  return (
    <Switch>
      <Match when={!checked() && offer().rows > 0}>
        <section class={styles.offer} data-test-id="car-offer">
          <p>
            <Show
              when={offer().month > 0}
              fallback={`${offer().loan?.name ?? 'A loan'} looks like this car’s loan.`}
            >
              {offer().rows === 1
                ? 'One thing in your entries looks like this car’s, '
                : `${writeNumber(offer().rows)} things in your entries look like this car’s, `}
              <b>{money(offer().month)}</b>
              {offer().loan ? ' and a loan.' : '.'}
            </Show>
          </p>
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
            {offer().rows === 1 ? 'Check it' : 'Check them'}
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
            From your entries
            <small>{line()}</small>
          </span>
          <Show when={used().rows > 0}>
            <span class={styles.rowAmount}>
              {used().month > 0 ? whole(used().month, props.currency) : used().loan?.name}
              <Show when={used().month > 0 && used().loan}>
                {(loan) => <small>and the {loan().name}</small>}
              </Show>
            </span>
          </Show>
          <Chevron />
        </button>
      </Match>
    </Switch>
  )
}
