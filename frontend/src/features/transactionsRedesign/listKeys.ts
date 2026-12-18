/**
 * Where an arrow key goes on the phone list (TransactionsRedesign.tsx), read from the list's
 * items rather than from what is rendered: a day header is stepped over, a stretch let go to keep
 * memory down is somewhere the step must wait for, and only when no row comes before is the step
 * up one to the list's keyboard stop.
 */

export interface KeyedItem {
  key: string
  kind: string
}

export type StepTarget =
  /** The row the step goes to. */
  | { kind: 'row'; index: number; key: string }
  /** A stretch let go (or loading) lies between: it comes back, then the step is taken. */
  | { kind: 'gap'; index: number }
  /** Nothing that way among the items: the list's top, or the end of what is loaded. */
  | { kind: 'none' }

export function stepTarget(items: readonly KeyedItem[], from: string, by: 1 | -1): StepTarget {
  const at = items.findIndex((item) => item.key === from)
  if (at < 0) return { kind: 'none' }
  for (let i = at + by; i >= 0 && i < items.length; i += by) {
    const item = items[i]!
    if (item.kind === 'row') return { kind: 'row', index: i, key: item.key }
    if (item.kind === 'gap') return { kind: 'gap', index: i }
  }
  return { kind: 'none' }
}
