/**
 * KeyboardShortcutsModal — a quick reference for the app's keyboard shortcuts.
 * Opened by the "?" key (App.tsx) or from Settings → About. Mirrors the
 * ChangelogModal overlay pattern; closes on backdrop click, the X, or Esc.
 */
import { For, Show } from 'solid-js'
import { slots, withSlots } from '../core/richText'
import { singleKeyShortcuts } from '../core/singleKeySwitch'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { SHORTCUTS } from './keyboardShortcuts.messages'
import styles from './KeyboardShortcutsModal.module.css'
import addStyles from './OrbitAdd/OrbitAddEntry.module.css'

interface Shortcut {
  combos: string[][] // each inner array is one chord ("Ctrl","K"); multiple = "or"
  label: string
}
interface Group {
  title: string
  shortcuts: Shortcut[]
}

// Show ⌘ on Apple platforms, Ctrl elsewhere. The handlers themselves accept both
// (Ctrl or Cmd); this only affects the label.
const IS_APPLE =
  typeof window !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(window.navigator.userAgent)
const MOD = IS_APPLE ? '⌘' : 'Ctrl'

const groups = (): Group[] => [
  {
    title: SHORTCUTS.general,
    shortcuts: [
      { combos: [[MOD, 'K']], label: SHORTCUTS.commandBar },
      { combos: [['N']], label: SHORTCUTS.pressAdd },
      { combos: [['T']], label: SHORTCUTS.addTransaction },
      { combos: [['?']], label: SHORTCUTS.thisGuide },
      { combos: [['Esc']], label: SHORTCUTS.closeDialog },
    ],
  },
  {
    title: SHORTCUTS.navigation,
    shortcuts: [{ combos: [['←'], ['→']], label: SHORTCUTS.period }],
  },
  {
    title: SHORTCUTS.inCommandBar,
    shortcuts: [
      { combos: [['↑'], ['↓']], label: SHORTCUTS.move },
      { combos: [['Enter']], label: SHORTCUTS.run },
    ],
  },
]

/** Keys pressed together, in a sentence. */
function Chord(props: { keys: string[] }) {
  return (
    <For each={props.keys}>
      {(key, i) => (
        <>
          {i() > 0 && <span class={styles.plus}>+</span>}
          <kbd class={styles.kbd}>{key}</kbd>
        </>
      )}
    </For>
  )
}

function Keys(props: { combos: string[][] }) {
  return (
    <span class={styles.keys}>
      <For each={props.combos}>
        {(combo, i) => (
          <>
            {i() > 0 && <span class={styles.or}>{SHORTCUTS.or}</span>}
            <For each={combo}>
              {(token, j) => (
                <>
                  {j() > 0 && <span class={styles.plus}>+</span>}
                  <kbd class={styles.kbd} data-arrow={/[←-↓]/.test(token) ? '' : undefined}>
                    {token}
                  </kbd>
                </>
              )}
            </For>
          </>
        )}
      </For>
    </span>
  )
}

export default function KeyboardShortcutsModal(props: { onClose: () => void }) {
  useSheetViewport(() => true)
  return (
    <div class={styles.overlay} onClick={props.onClose}>
      {/* Modal, and says so: a page that shuts something of its own on Escape (Transactions'
          entry form, the loan chart) leaves Escape to a dialog that is over it. */}
      <div
        ref={(el) => {
          dialogFocus(el, {
            onEscape: () => {
              props.onClose()
            },
          })
        }}
        class={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label={SHORTCUTS.title}
        data-test-id="shortcuts-modal"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.header}>
          <h2 data-test-id="shortcuts-title">{SHORTCUTS.title}</h2>
          <button
            type="button"
            class={styles.closeBtn}
            onClick={props.onClose}
            aria-label={WORDS.close}
          >
            <svg
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div class={styles.body}>
          <Show when={!singleKeyShortcuts()}>
            <p class={addStyles.singleKeysOff} data-test-id="shortcuts-off">
              {SHORTCUTS.off}
            </p>
          </Show>
          <For each={groups()}>
            {(group) => (
              <div class={styles.group}>
                <h4 class={styles.groupTitle}>{group.title}</h4>
                <For each={group.shortcuts}>
                  {(s) => (
                    <div class={styles.row}>
                      <Keys combos={s.combos} />
                      <span class={styles.label}>{s.label}</span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
          <p class={styles.footnote}>
            {withSlots(SHORTCUTS.reserved(slots('taken', 'use')), {
              taken: () => <Chord keys={[MOD, 'Shift', 'T']} />,
              use: () => <Chord keys={[MOD, 'K']} />,
            })}
          </p>
        </div>
      </div>
    </div>
  )
}
