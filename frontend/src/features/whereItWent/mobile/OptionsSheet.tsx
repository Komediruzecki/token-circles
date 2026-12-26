import { Show } from 'solid-js'
import { DeckGlyph } from '../../../components/deck/DeckParts'
import { LookSwitch } from '../../publicCards/LookSwitch'
import { DataBar } from '../builder/DataBar'
import { DisplaySwitch } from '../controls/DisplaySwitch'
import { PeriodSwitch } from '../controls/PeriodSwitch'
import { PresetChips } from '../controls/PresetChips'
import styles from '../WhereItWent.module.css'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../../core/themes'
import type { CardStore } from '../createCard'

/**
 * Mobile Options bottom sheet: real entries, period, theme, amounts/shares, examples,
 * animation playback, and link back into the main app.
 * Switches keep the sheet open; examples and Fill close it.
 */
export function OptionsSheet(props: {
  store: CardStore
  look?: Accessor<ThemeId>
  onBeforeLookReveal?: (next: ThemeId) => void
  playing: boolean
  reducedMotion: boolean
  onTogglePlay: () => void
  onClose: () => void
}) {
  return (
    <div class={styles.optionsList}>
      <DataBar store={props.store} onFilled={props.onClose} />

      <div class={styles.optionGroup}>
        <span class={styles.optionLabel}>Period</span>
        <PeriodSwitch store={props.store} />
      </div>

      <div class={styles.optionGroup}>
        <span class={styles.optionLabel}>Look</span>
        <LookSwitch look={props.look} onBeforeReveal={props.onBeforeLookReveal} />
      </div>

      <div class={styles.optionGroup}>
        <span class={styles.optionLabel}>Show</span>
        <DisplaySwitch store={props.store} />
      </div>

      <div class={styles.optionGroup}>
        <span class={styles.optionLabel}>Examples</span>
        <PresetChips store={props.store} onPicked={props.onClose} />
      </div>

      <div class={styles.optionLinks}>
        <Show when={!props.reducedMotion}>
          <button
            type="button"
            class={styles.optionLinkRow}
            data-test-id="wiw-play"
            disabled={props.store.primaryLayout().isEmpty}
            onClick={() => {
              props.onClose()
              props.onTogglePlay()
            }}
          >
            <span>{props.playing ? 'Stop animation' : 'Play animation'}</span>
            <DeckGlyph name={props.playing ? 'stop' : 'play'} size={16} />
          </button>
        </Show>

        <a href="/" class={styles.optionLinkRow}>
          <span>Open Token Circles</span>
          <DeckGlyph name="arrowRight" size={16} />
        </a>
      </div>
    </div>
  )
}
