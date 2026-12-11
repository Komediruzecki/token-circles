/**
 * What the rest of the app knows of the add button at the bottom right (brand redesign, behind
 * core/redesignGate.ts). The button and its fan are a chunk of their own (components/OrbitAdd);
 * this is the little the app's entry needs beside it:
 *
 * - whether the fan is open, so the period's arrow keys and swipes and the passkey offer stand
 *   aside while it is;
 * - a way for a page to open the quick entry (the Guided Orbit), which App owns.
 */
import { createSignal } from 'solid-js'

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
