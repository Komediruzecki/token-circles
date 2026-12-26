import { For } from 'solid-js'
import { onRadioGroupKey } from '../../components/deck/DeckParts'
import { chooseTheme } from '../../core/themeChoice'
import { THEMES } from '../../core/themes'
import { APPEARANCE } from '../settings/appearance.messages'
import { openTheme } from '../settings/openTheme'
import { createDocumentLook } from './documentLook'
import styles from './LookSwitch.module.css'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../core/themes'

const LOOK_IDS: readonly ThemeId[] = THEMES.map((t) => t.id)

export interface LookSwitchProps {
  /** Active look accessor; defaults to observing `<html data-theme>`. */
  look?: Accessor<ThemeId>
  /** Prefix for `data-test-id` (`{prefix}-theme-{id}`). Defaults to `'wiw'`. */
  testIdPrefix?: string
  /** Optional synchronous hook invoked inside `openTheme`'s apply callback after `chooseTheme(id)`. */
  onBeforeReveal?: (next: ThemeId) => void
}

export function LookSwitch(props: LookSwitchProps) {
  const [fallbackLook] = props.look ? [props.look] : createDocumentLook()
  const activeLook = () => (props.look ? props.look() : fallbackLook())
  const prefix = () => props.testIdPrefix ?? 'wiw'
  const buttonRefs = new Map<ThemeId, HTMLButtonElement>()

  // A pointer press opens the theme as a circle from the tapped segment; keyboard switches at once.
  let pressed = false

  const select = (id: ThemeId, from: HTMLElement | undefined, viaPointer: boolean) => {
    const apply = () => {
      chooseTheme(id)
      props.onBeforeReveal?.(id)
    }
    if (!from) {
      apply()
      return
    }
    void openTheme(id, from, apply, viaPointer)
  }

  return (
    <div class={styles.row}>
      <div
        class={styles.track}
        role="radiogroup"
        aria-label="Look"
        onPointerDown={() => {
          pressed = true
        }}
        onKeyDown={(event) => {
          pressed = false
          onRadioGroupKey(LOOK_IDS, activeLook, (next) => {
            select(next, buttonRefs.get(next), false)
          })(event)
        }}
      >
        <For each={LOOK_IDS}>
          {(id) => {
            const checked = () => activeLook() === id
            return (
              <button
                ref={(el) => {
                  buttonRefs.set(id, el)
                }}
                type="button"
                role="radio"
                tabIndex={checked() ? 0 : -1}
                aria-checked={checked()}
                data-test-id={`${prefix()}-theme-${id}`}
                class={styles.segment}
                onClick={(e) => {
                  select(id, e.currentTarget, pressed)
                  pressed = false
                }}
              >
                {APPEARANCE[id]}
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
