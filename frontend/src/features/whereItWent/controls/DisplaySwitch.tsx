import { onRadioGroupKey } from '../../../components/deck/DeckParts'
import styles from '../WhereItWent.module.css'
import type { DisplayMode } from '../model'

export interface DisplayStoreLike {
  input: () => { display: DisplayMode }
  setDisplay: (next: DisplayMode) => void
}

export function DisplaySwitch(props: {
  store: DisplayStoreLike
  testIdPrefix?: string
  sharesLabel?: string
}) {
  const inp = () => props.store.input()
  const prefix = () => props.testIdPrefix ?? 'wiw'

  return (
    <div class={styles.trackRow}>
      <div
        class={styles.track}
        role="radiogroup"
        aria-label="Amounts or shares"
        onKeyDown={onRadioGroupKey(
          ['amounts', 'shares'] as const,
          () => inp().display,
          (next) => {
            props.store.setDisplay(next)
          }
        )}
      >
        <button
          type="button"
          role="radio"
          aria-checked={inp().display === 'amounts'}
          data-test-id={`${prefix()}-display-amounts`}
          class={styles.segment}
          onClick={() => {
            props.store.setDisplay('amounts')
          }}
        >
          Amounts
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={inp().display === 'shares'}
          data-test-id={`${prefix()}-display-shares`}
          class={styles.segment}
          onClick={() => {
            props.store.setDisplay('shares')
          }}
        >
          {props.sharesLabel ?? 'Shares only'}
        </button>
      </div>
    </div>
  )
}
