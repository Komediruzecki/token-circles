import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import type { ThemePolarity } from '../model'

export interface ThemeStoreLike {
  input: () => { theme: ThemePolarity }
  setTheme: (next: ThemePolarity) => void
}

export function ThemeSwitch(props: { store: ThemeStoreLike; testIdPrefix?: string }) {
  const inp = () => props.store.input()
  const prefix = () => props.testIdPrefix ?? 'wiw'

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
        data-test-id={`${prefix()}-theme-dark`}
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
        data-test-id={`${prefix()}-theme-light`}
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
