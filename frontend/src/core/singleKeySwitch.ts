/**
 * singleKeySwitch — whether the single-key shortcuts work on this device: "?" for the shortcuts
 * guide, and with the redesign gate open N for the add button and T for a transaction
 * (core/singleKeys.ts).
 *
 * On by default. A key with no modifier is also what speech input types and what a stray brush of
 * the keyboard presses, so a person can turn them off (WCAG 2.1.4, Character Key Shortcuts).
 * Settings > Appearance draws the switch with the redesign gate open; closed, "?" works as it
 * always has, whatever is stored.
 *
 * Kept per device in localStorage, as core/uiPrefs.ts keeps its preferences and for the same
 * reasons, but in a file of its own that does nothing until it is first read. Everything that reads
 * it tests REDESIGN_CAN_OPEN first (core/redesignGate.ts), so a production build whose gate stays
 * closed leaves the file out, and uiPrefs.ts stays a chunk of the pages that use it.
 */
import { createSignal } from 'solid-js'
import type { Signal } from 'solid-js'

const KEY = 'finance-single-key-shortcuts'
const DEFAULT = true

/** What this device has stored. Storage that throws, or holds what this file never wrote, is the default. */
function stored(): boolean {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return DEFAULT
  } catch {
    return DEFAULT
  }
}

let state: Signal<boolean> | undefined

/** The switch, made on first use, which is also when it starts to follow the other tabs. */
function switchState(): Signal<boolean> {
  if (state === undefined) {
    const made = createSignal(stored())
    state = made
    // The switch flipped in another tab of this device: storage tells every other tab, and the
    // keys follow it here without a reload. A cleared storage (no key) is the default again.
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === KEY || e.key === null) made[1](stored())
      })
    }
  }
  return state
}

/** Whether the single-key shortcuts work on this device. Reactive. */
export function singleKeyShortcuts(): boolean {
  return switchState()[0]()
}

export function setSingleKeyShortcuts(on: boolean): void {
  switchState()[1](on)
  try {
    localStorage.setItem(KEY, String(on))
  } catch {
    /* A switch that cannot be remembered still applies for this session. */
  }
}

/** Test seam: drop the stored value and go back to the default. */
export function resetSingleKeySwitch(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing stored to remove */
  }
  switchState()[1](DEFAULT)
}
