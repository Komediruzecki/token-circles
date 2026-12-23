import { For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { PRESETS } from '../presets'
import type { CardStore } from '../createCard'

export function PresetChips(props: { store: CardStore; onPicked?: () => void }) {
  const customActive = () =>
    props.store.hasCustomDraft() &&
    !props.store.isExample() &&
    !props.store.realState().active &&
    props.store.activePreset() === null

  return (
    <div class={deck.chipRow}>
      <Show when={props.store.hasCustomDraft()}>
        <button
          type="button"
          aria-pressed={customActive()}
          class={deck.chip}
          classList={{ [deck.chipOn]: customActive() }}
          data-test-id="wiw-preset-custom"
          onClick={() => {
            props.store.restoreCustomDraft()
            props.onPicked?.()
          }}
        >
          My numbers
        </button>
      </Show>
      <For each={PRESETS}>
        {(p) => (
          <button
            type="button"
            aria-pressed={props.store.activePreset() === p.id}
            class={deck.chip}
            classList={{ [deck.chipOn]: props.store.activePreset() === p.id }}
            data-test-id={`wiw-preset-${p.id}`}
            onClick={() => {
              props.store.applyPreset(p.id)
              props.onPicked?.()
            }}
          >
            {p.label}
          </button>
        )}
      </For>
    </div>
  )
}
