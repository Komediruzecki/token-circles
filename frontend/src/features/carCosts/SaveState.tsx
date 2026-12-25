/** What the page says of saving: a word at rest, and why it did not work with a way to try again. */
import { Show } from 'solid-js'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { WORDS } from '../../core/words.messages'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import type { CarPlanState } from './carPlanState'

export function statusWords(state: CarPlanState): string {
  if (activeIsTotalsOnly()) return CAR_COSTS.totalsOnly
  if (activeIsReadOnly()) return CAR_COSTS.viewOnly
  if (state.status() === 'saving') return CAR_COSTS.saving
  return state.status() === 'saved' ? CAR_COSTS.saved : ''
}

export function SaveFailed(props: { state: CarPlanState }) {
  return (
    <Show when={props.state.status() === 'failed'}>
      <p class={styles.failed} role="alert" data-test-id="car-save-failed">
        <span>{props.state.problem()}</span>
        <button
          type="button"
          class={styles.link}
          onClick={() => {
            props.state.saveNow()
          }}
        >
          {WORDS.tryAgain}
        </button>
      </p>
    </Show>
  )
}
