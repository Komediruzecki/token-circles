import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import type { CardStore } from '../createCard'

export function ThemeSwitch(props: { store: CardStore }) {
  const inp = () => props.store.input()

  return (
    <div
      class={deck.chipRow}
      role="radiogroup"
      aria-label="Card theme"
      onKeyDown={onRadioGroupKey(
        ['dark', 'light'] as const,
        () => inp().theme,
        (next) => {
          props.store.setTheme(next)
        }
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={inp().theme === 'dark'}
        data-test-id="wiw-theme-dark"
        class={deck.chip}
        classList={{ [deck.chipOn]: inp().theme === 'dark' }}
        onClick={() => {
          props.store.setTheme('dark')
        }}
      >
        <DeckGlyph name="moon" size={14} />
        Dark
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={inp().theme === 'light'}
        data-test-id="wiw-theme-light"
        class={deck.chip}
        classList={{ [deck.chipOn]: inp().theme === 'light' }}
        onClick={() => {
          props.store.setTheme('light')
        }}
      >
        <DeckGlyph name="sun" size={14} />
        Light
      </button>
    </div>
  )
}
