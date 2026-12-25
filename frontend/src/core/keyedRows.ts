/**
 * Rows that stay while their list is read again. Each read answers new objects, and `<For>` keys
 * its rows by object, so every row was made again: the focus fell to the page, and what a row had
 * open was closed. Here `<For>` goes over the rows' keys, strings that stay equal from one read to
 * the next, and each row reads its item by its key.
 */
import { createComputed, createMemo, on } from 'solid-js'
import type { Accessor } from 'solid-js'

export interface KeyedRows<T> {
  /** The rows' keys, in the list's order: what `<For each>` goes over. */
  keys: Accessor<string[]>
  /**
   * The item of `key` as the list stands; called once per row as it is made. A row on its way out
   * keeps its last item, so nothing it draws reads one that is gone.
   */
  row: (key: string) => Accessor<T>
}

export function keyedRows<T>(
  list: Accessor<readonly T[]>,
  keyOf: (item: T) => string
): KeyedRows<T> {
  const byKey = createMemo(() => new Map(list().map((item) => [keyOf(item), item] as const)))
  const keys = createMemo(() => [...byKey().keys()])
  // A row that moves is taken off the page and put back, and what is taken off loses the focus. Read before
  // the rows move (a computed runs ahead of what draws), and given back once they have.
  createComputed(
    on(
      keys,
      () => {
        const held = document.activeElement
        if (!(held instanceof HTMLElement) || held === document.body) return
        queueMicrotask(() => {
          if (held.isConnected && document.activeElement === document.body)
            held.focus({ preventScroll: true })
        })
      },
      { defer: true }
    )
  )
  return {
    keys,
    row: (key) => {
      const first = byKey().get(key)
      return createMemo<T>((last) => byKey().get(key) ?? last, first as T)
    },
  }
}
