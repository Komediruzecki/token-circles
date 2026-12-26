/** The way in to the free alternatives, under the figures of a subscription's sheet. */
import { Show } from 'solid-js'
import { iconSvgByKey } from '../../components/CategoryIcon'
import { FREE_WAYS } from './freeAlternatives.messages'
import styles from './FreeAlternatives.module.css'
import type { FreeAlternativesOfSheet } from './createFreeAlternatives'

export default function FreeAlternativesRow(props: {
  alternatives: FreeAlternativesOfSheet
  class?: string
}) {
  return (
    <Show when={props.alternatives.answers()}>
      {(answers) => (
        <button
          ref={(el) => {
            props.alternatives.holdRow(el)
          }}
          type="button"
          class={`${styles.row} ${props.class ?? ''}`}
          data-read-only-ok="true"
          data-test-id="free-alternatives-row"
          onClick={() => {
            props.alternatives.show()
          }}
        >
          <span class={styles.rowIcon} aria-hidden="true">
            {iconSvgByKey('gift', 18)}
          </span>
          <span class={styles.rowLabel}>{FREE_WAYS.row}</span>
          <span class={styles.rowCount} data-test-id="free-alternatives-count">
            {answers().count}
          </span>
          <svg
            class={styles.rowArrow}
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
      )}
    </Show>
  )
}
