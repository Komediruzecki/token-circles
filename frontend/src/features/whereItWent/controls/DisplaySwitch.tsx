import deck from '../../../components/deck/Deck.module.css'
import { onRadioGroupKey } from '../../../components/deck/DeckParts'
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
    <div
      class={deck.chipRow}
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
        class={deck.chip}
        classList={{ [deck.chipOn]: inp().display === 'amounts' }}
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
        class={deck.chip}
        classList={{ [deck.chipOn]: inp().display === 'shares' }}
        onClick={() => {
          props.store.setDisplay('shares')
        }}
      >
        {props.sharesLabel ?? 'Shares only'}
      </button>
    </div>
  )
}
