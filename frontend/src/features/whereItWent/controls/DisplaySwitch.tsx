import deck from '../../../components/deck/Deck.module.css'
import { onRadioGroupKey } from '../../../components/deck/DeckParts'
import type { CardStore } from '../createCard'

export function DisplaySwitch(props: { store: CardStore }) {
  const inp = () => props.store.input()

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
        data-test-id="wiw-display-amounts"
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
        data-test-id="wiw-display-shares"
        class={deck.chip}
        classList={{ [deck.chipOn]: inp().display === 'shares' }}
        onClick={() => {
          props.store.setDisplay('shares')
        }}
      >
        Shares only
      </button>
    </div>
  )
}
