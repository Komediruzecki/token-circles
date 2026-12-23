/**
 * Prototype only: switches between the looks from any page, and replays the page's entrance.
 */
import { createSignal, For } from 'solid-js'
import { LOOKS } from '../../core/looks'
import { theme } from '../../core/theme'
import styles from './LookSwitch.module.css'

export default function LookSwitch() {
  const [active, setActive] = createSignal(theme.getTheme())
  const pick = (id: string) => {
    theme.setTheme(id)
    setActive(id)
    window.dispatchEvent(new CustomEvent('tc:look', { detail: id }))
  }
  return (
    <div class={styles.bar} role="group" aria-label="Look" data-test-id="look-switch">
      <For each={LOOKS}>
        {(l) => (
          <button
            type="button"
            class={styles.look}
            aria-pressed={active() === l.id}
            aria-label={l.label}
            title={l.label}
            onClick={() => {
              pick(l.id)
            }}
          >
            <span class={styles.disc} style={{ background: l.disc, '--light': l.light }} />
            <span class={styles.name}>{l.label}</span>
          </button>
        )}
      </For>
      <button
        type="button"
        class={styles.replay}
        aria-label="Replay the entrance"
        title="Replay the entrance"
        onClick={() => window.dispatchEvent(new CustomEvent('tc:replay'))}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 12a8 8 0 1 0 2.6-5.9" />
          <path d="M4 4v4.5h4.5" />
        </svg>
      </button>
    </div>
  )
}
