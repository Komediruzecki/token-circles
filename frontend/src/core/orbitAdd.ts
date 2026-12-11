/**
 * What the rest of the app knows of the add button at the bottom right (brand redesign, behind
 * core/redesignGate.ts). The button and its fan are a chunk of their own (components/OrbitAdd);
 * this is the little the app's entry needs beside it:
 *
 * - whether the fan is open, so the period's arrow keys and swipes and the passkey offer stand
 *   aside while it is;
 * - a way for a page to open the quick entry (the Guided Orbit), which App owns;
 * - a press on the button for the N key (pressOrbitAdd), which the button provides once loaded;
 * - whether a page draws its own add buttons in its header (headerAddsShown).
 */
import { createSignal } from 'solid-js'
import { redesignShown } from './redesignGate'

/** Is the add fan open? Set by the fan; false whenever it is not drawn. */
export const [orbitAddOpen, setOrbitAddOpen] = createSignal(false)

let quickEntry: (() => void) | null = null

/** App says how the quick entry opens. Returns what takes that back. */
export function provideQuickEntry(open: () => void): () => void {
  quickEntry = open
  return () => {
    if (quickEntry === open) quickEntry = null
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

/**
 * Whether a page draws its add buttons in its header, as it always has: with the redesign gate
 * closed. Open, the add button's fan offers them under the same test ids (core/pageAdds.ts), and
 * what sat beside them moves to the row it acts on.
 */
export function headerAddsShown(): boolean {
  return !redesignShown()
}
