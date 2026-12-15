/**
 * KeyboardShortcutsModal — a quick reference for the app's keyboard shortcuts.
 * Opened by the "?" key (App.tsx) or from Settings → About. Mirrors the
 * ChangelogModal overlay pattern; closes on backdrop click, the X, or Esc.
 */
import { For, Show } from 'solid-js'
import { REDESIGN_CAN_OPEN, redesignShown } from '../core/redesignGate'
import { singleKeyShortcuts } from '../core/singleKeySwitch'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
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

const GROUPS: Group[] = [
  {
    title: 'General',
    shortcuts: [
      { combos: [[MOD, 'K']], label: 'Open the command bar — add a transaction or jump anywhere' },
      { combos: [['?']], label: 'Show this shortcuts guide' },
      { combos: [['Esc']], label: 'Close a dialog' },
    ],
  },
  {
    title: 'Navigation',
    shortcuts: [
      {
        combos: [['←'], ['→']],
        label: 'Previous / next period (month, range, or year) — on any page',
      },
    ],
  },
  {
    title: 'Command bar',
    shortcuts: [
      { combos: [['↑'], ['↓']], label: 'Move the selection' },
      { combos: [['Enter']], label: 'Run the selected action' },
    ],
  },
]

/**
 * With the redesign gate open: the add button's keys (core/singleKeys.ts), after the command bar.
 * A production build with the gate closed lists GROUPS alone (REDESIGN_CAN_OPEN below).
 */
const ADD_KEYS: Shortcut[] = [
  { combos: [['N']], label: 'Press the add button at the bottom right' },
  { combos: [['T']], label: 'Add a transaction, from any page' },
]

function groups(): Group[] {
  if (!redesignShown()) return GROUPS
  const [general, ...rest] = GROUPS
  const [commandBar, ...others] = general.shortcuts
  return [{ ...general, shortcuts: [commandBar, ...ADD_KEYS, ...others] }, ...rest]
}

function Keys(props: { combos: string[][] }) {
  return (
    <span class={styles.keys}>
      <For each={props.combos}>
        {(combo, i) => (
          <>
            {i() > 0 && <span class={styles.or}>or</span>}
            <For each={combo}>
              {(token, j) => (
                <>
                  {j() > 0 && <span class={styles.plus}>+</span>}
                  <kbd class={styles.kbd}>{token}</kbd>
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
        aria-label="Keyboard shortcuts"
        data-test-id="shortcuts-modal"
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <div class={styles.header}>
          <h2 data-test-id="shortcuts-title">Keyboard shortcuts</h2>
          <button type="button" class={styles.closeBtn} onClick={props.onClose} aria-label="Close">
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
          {REDESIGN_CAN_OPEN && (
            <Show when={redesignShown() && !singleKeyShortcuts()}>
              <p class={addStyles.singleKeysOff} data-test-id="shortcuts-off">
                N, T and ? are off on this device. Settings turns them back on, under Appearance.
              </p>
            </Show>
          )}
          {/* Read once, as the guide opens (redesignShown() keeps its first answer for the page's
              life). Read that way, a production build with the gate closed compiles this to the
              plain list it always had. */}
          <For each={/* @once */ REDESIGN_CAN_OPEN ? groups() : GROUPS}>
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
            <kbd class={styles.kbd}>{MOD}</kbd>
            <span class={styles.plus}>+</span>
            <kbd class={styles.kbd}>Shift</kbd>
            <span class={styles.plus}>+</span>
            <kbd class={styles.kbd}>T</kbd> also opens the command bar, but most browsers reserve it
            (reopen last tab) — prefer <kbd class={styles.kbd}>{MOD}</kbd>
            <span class={styles.plus}>+</span>
            <kbd class={styles.kbd}>K</kbd>.
          </p>
        </div>
      </div>
    </div>
  )
}
