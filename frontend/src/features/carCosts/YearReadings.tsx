/**
 * Two ways to read the same twelve months, on one line with two brackets. What leaves the account
 * and what the car costs share the paid part: the loan repaid is only in the first, because it buys
 * a car the person owns, and the value lost only in the second, because no payment shows it.
 */
import { Show } from 'solid-js'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { slots, withSlots } from '../../core/richText'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import { whole } from './carWords'

/** Whole units of the currency: the page's own figures, so each reading is the sum of its marks. */
export interface YearShown {
  kept: number
  paid: number
  lost: number
}

export default function YearReadings(props: { year: YearShown; currency: string }) {
  const total = () => props.year.kept + props.year.paid + props.year.lost
  const leaves = () => props.year.kept + props.year.paid
  const costs = () => props.year.paid + props.year.lost
  const share = (units: number) => `${((units / Math.max(1, total())) * 100).toFixed(2)}%`

  return (
    <section class={styles.section} data-test-id="car-readings">
      <InfoTipRow class={styles.head}>
        <h2>{CAR_COSTS.readings}</h2>
        <InfoTip label={CAR_COSTS.aboutReadings} text={CAR_COSTS.readingsTip} />
      </InfoTipRow>
      <figure class={styles.readings}>
        <p class={styles.reading}>
          {withSlots(CAR_COSTS.leaves(slots('amount')), {
            amount: () => <strong>{whole(leaves(), props.currency)}</strong>,
          })}
        </p>
        <div class={styles.bracketTop} style={{ width: share(leaves()) }} />
        <div class={styles.yearBar}>
          <Show when={props.year.kept > 0}>
            <i class={styles.barKept} style={{ 'flex-grow': props.year.kept }} />
          </Show>
          <Show when={props.year.paid > 0}>
            <i class={styles.barPaid} style={{ 'flex-grow': props.year.paid }} />
          </Show>
          <Show when={props.year.lost > 0}>
            <i class={styles.barLost} style={{ 'flex-grow': props.year.lost }} />
          </Show>
        </div>
        <div class={styles.bracketBottom} style={{ width: share(costs()) }} />
        <p class={styles.reading}>
          {/* Under its bracket, or as near to it as the words leave room for. */}
          <i class={styles.shove} style={{ 'flex-basis': share(props.year.kept) }} />
          <span class={styles.readingWords}>
            {withSlots(CAR_COSTS.costs(slots('amount')), {
              amount: () => <strong>{whole(costs(), props.currency)}</strong>,
            })}
          </span>
        </p>
        <ul class={styles.readingKey}>
          <Show when={props.year.kept > 0}>
            <li>
              <i class={styles.markKept} />
              {CAR_COSTS.kept({ amount: whole(props.year.kept, props.currency) })}
            </li>
          </Show>
          <Show when={props.year.lost > 0}>
            <li>
              <i class={styles.markLost} />
              {CAR_COSTS.unseen({ amount: whole(props.year.lost, props.currency) })}
            </li>
          </Show>
        </ul>
      </figure>
    </section>
  )
}
