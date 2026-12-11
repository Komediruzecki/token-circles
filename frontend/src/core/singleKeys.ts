/**
 * The single-key shortcuts, and which one a key press is.
 *
 * "?" opens the shortcuts guide, as it always has. With the redesign gate open there are two more:
 * N does what a press on the add button at the bottom right does (the page's adds, or the quick
 * entry where a page has none), and T opens the quick entry from any page.
 *
 * None of them is a key with Ctrl, Cmd or Alt held: those belong to the browser and the command
 * bar. N and T also leave a held-down key alone (one press, one action) and a key that is part of
 * composing text. Settings can turn all three off (core/uiPrefs.ts, singleKeyShortcuts); the switch
 * is drawn with the gate open, so with it closed "?" works whatever is stored.
 *
 * This decides only which shortcut a press is. Whether the page lets it act (a field being typed
 * in, a dialog open) is asked where the keys are heard: App.tsx, and the add button's fan.
 */

export type SingleKey = 'help' | 'add' | 'transaction'

/** What a key press carries that this reads: a KeyboardEvent has all of it. */
export interface KeyPress {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly repeat?: boolean
  readonly isComposing?: boolean
}

/**
 * Which single-key shortcut `press` is, or null for none. `gateOpen` is the redesign gate,
 * `switchedOn` the Settings switch.
 */
export function singleKey(
  press: KeyPress,
  gateOpen: boolean,
  switchedOn: boolean
): SingleKey | null {
  if (press.ctrlKey || press.metaKey || press.altKey) return null
  if (press.key === '?') return !gateOpen || switchedOn ? 'help' : null
  if (!gateOpen || !switchedOn || press.repeat === true || press.isComposing === true) return null
  const key = press.key.toLowerCase()
  if (key === 'n') return 'add'
  if (key === 't') return 'transaction'
  return null
}
