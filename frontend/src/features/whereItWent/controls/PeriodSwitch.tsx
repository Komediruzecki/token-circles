import { For } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { onRadioGroupKey } from '../../../components/deck/DeckParts'
import type { CardStore } from '../createCard'
import type { PeriodMode } from '../model'

const PERIOD_OPTIONS: ReadonlyArray<{ id: PeriodMode; label: string }> = [
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'both', label: 'Both' },
]

export function PeriodSwitch(props: { store: CardStore }) {
  const inp = () => props.store.input()

  return (
    <div
      class={deck.chipRow}
      role="radiogroup"
      aria-label="Period shown on card"
      onKeyDown={onRadioGroupKey(
        ['month', 'year', 'both'] as const,
        () => inp().period,
        (next) => {
          props.store.setPeriod(next)
        }
      )}
    >
      <For each={PERIOD_OPTIONS}>
        {(opt) => (
          <button
            type="button"
            role="radio"
            aria-checked={inp().period === opt.id}
            class={deck.chip}
            classList={{ [deck.chipOn]: inp().period === opt.id }}
            data-test-id={`wiw-period-${opt.id}`}
            onClick={() => {
              props.store.setPeriod(opt.id)
            }}
          >
            {opt.label}
          </button>
        )}
      </For>
    </div>
  )
}
