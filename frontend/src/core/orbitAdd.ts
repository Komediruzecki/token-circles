/**
 * What the rest of the app knows of the add button at the bottom right (brand redesign, behind
 * core/redesignGate.ts). The button and its fan are a chunk of their own (components/OrbitAdd);
 * this is the little the app's entry needs beside it:
 *
 * - whether the fan is open, so the period's arrow keys and swipes and the passkey offer stand
 *   aside while it is;
 * - whether its chunk failed to load, so the stand-in button holds its place and the pages draw
 *   their own add buttons again;
 * - a way for a page to open the quick entry (the Guided Orbit), which App owns;
 * - a press on the button for the N key (pressOrbitAdd), which the button provides once loaded;
 * - a way to shut the fan (closeOrbitAdd), for App when a quick entry opens;
 * - whether a page draws its own add buttons in its header (headerAddsShown);
 * - the button's id, where focus goes when the button arrives (ORBIT_ADD_BUTTON_ID).
 *
 * Every caller tests REDESIGN_CAN_OPEN first, so a production build with the gate closed has none
 * of this. The signals are made with a pure call for the same reason: nothing kept, nothing made.
 */
import { createSignal } from 'solid-js'
import { redesignShown } from './redesignGate'

/**
 * The add button's id. When the fan's chunk arrives while the quick-add button standing in for it
 * has focus, App's ChunkBoundary hands focus to the add button by it. The boundary's own pick, the
 * part's first control, finds the button only because it comes first in the markup: the fan's
 * chips are buttons too, and they stay in the page, hidden, while the fan is shut.
 */
export const ORBIT_ADD_BUTTON_ID = 'orbit-add-button'

const open = /* @__PURE__ */ createSignal(false)

/** Is the add fan open? Set by the fan; false whenever it is not drawn. Reactive. */
export function orbitAddOpen(): boolean {
  return open[0]()
}

export function setOrbitAddOpen(isOpen: boolean): void {
  open[1](isOpen)
}

const failed = /* @__PURE__ */ createSignal(false)

/**
 * Did the fan's chunk fail to load in this page? The stand-in button says so while it holds the
 * fan's place for good (App's ChunkBoundary), and takes it back when it goes. Reactive.
 */
export function orbitAddFailed(): boolean {
  return failed[0]()
}

export function setOrbitAddFailed(isFailed: boolean): void {
  failed[1](isFailed)
}

let quickEntry: (() => void) | null = null

/** App says how the quick entry opens. Returns what takes that back. */
export function provideQuickEntry(openEntry: () => void): () => void {
  quickEntry = openEntry
  return () => {
    if (quickEntry === openEntry) quickEntry = null
  }
}

/** Open the quick entry, as the add button does on a page without adds of its own. */
export function openQuickEntry(): void {
  quickEntry?.()
}

let press: (() => void) | null = null

/** The add button says how a press on it is made. Returns what takes that back. */
export function provideOrbitAddPress(pressButton: () => void): () => void {
  press = pressButton
  return () => {
    if (press === pressButton) press = null
  }
}

/**
 * Press the add button, as the N key does. Until the button has loaded, and if it never does, the
 * quick-add button stands in its place, and this does what a press on that does: the quick entry.
 */
export function pressOrbitAdd(): void {
  if (press) press()
  else openQuickEntry()
}

let shut: (() => void) | null = null

/** The add button says how its fan is shut. Returns what takes that back. */
export function provideOrbitAddClose(shutFan: () => void): () => void {
  shut = shutFan
  return () => {
    if (shut === shutFan) shut = null
  }
}

/**
 * Shut the fan if it is open, leaving focus where it is: App calls this as a quick entry opens, so
 * the two are never open together. Nothing while the button has not loaded.
 */
export function closeOrbitAdd(): void {
  shut?.()
}

/**
 * Whether a page draws its add buttons in its header, as it always has: with the redesign gate
 * closed. Open, the add button's fan offers them under the same test ids (core/pageAdds.ts), and
 * what sat beside them moves to the row it acts on; if the fan's chunk failed to load, the stand-in
 * button opens only the quick entry, so the pages draw their own again.
 */
export function headerAddsShown(): boolean {
  return !redesignShown() || orbitAddFailed()
}
