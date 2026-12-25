/**
 * The theme, in Settings, Appearance: a small picture of each to choose from, and Match device, which
 * is light or dark as the device is set. The choice is kept here and on the account
 * (core/themeChoice.ts), and the new theme opens over the page from its picture.
 */
import { For } from 'solid-js'
import { systemLight } from '../../core/screenTheme'
import { chooseTheme, themeChoice } from '../../core/themeChoice'
import { THEMES } from '../../core/themes'
import { APPEARANCE } from './appearance.messages'
import { openTheme } from './openTheme'
import styles from './ThemePicker.module.css'
import type { ThemeChoice } from '../../../../shared/accountStateKeys'
import type { ThemeId } from '../../core/themes'

const CHOICES: readonly ThemeChoice[] = [...THEMES.map((theme) => theme.id), 'device']

/** A theme in small: its ground and its light, and the colour of its main action on a card. */
function Picture(props: { theme: ThemeId }) {
  return (
    <span class={styles.picture} data-theme={props.theme}>
      <span class={styles.card}>
        <span class={styles.dot} />
        <span class={styles.lines} />
      </span>
    </span>
  )
}

export default function ThemePicker() {
  // A press opens the new theme from its picture; from the keyboard it is there at once.
  let pressed = false
  const choose = (choice: ThemeChoice, picture: HTMLElement) => {
    const apply = () => {
      chooseTheme(choice)
    }
    const theme = choice === 'device' ? (systemLight() ? 'light' : 'dark') : choice
    void openTheme(theme, picture, apply, pressed)
  }
  return (
    <fieldset
      class={styles.picker}
      onPointerDown={() => {
        pressed = true
      }}
      onKeyDown={() => {
        pressed = false
      }}
    >
      <legend class={styles.legend}>{APPEARANCE.theme}</legend>
      <For each={CHOICES}>
        {(choice) => (
          <label class={styles.choice} data-test-id={`theme-${choice}`}>
            <input
              class={styles.radio}
              type="radio"
              name="theme"
              value={choice}
              checked={themeChoice() === choice}
              onChange={(e) => {
                choose(choice, e.currentTarget.parentElement!)
              }}
            />
            <span class={styles.frame} aria-hidden="true">
              {choice === 'device' ? (
                <>
                  <Picture theme="dark" />
                  <Picture theme="light" />
                </>
              ) : (
                <Picture theme={choice} />
              )}
            </span>
            <span>{APPEARANCE[choice]}</span>
          </label>
        )}
      </For>
    </fieldset>
  )
}
