/**
 * Rows that stay while the list is read again. Each read of the loan's history answers new objects,
 * and `<For>` keys its rows by object, so every row was made again: focus fell to the page and an
 * opened list lost its open year. Here `<For>` goes over the rows' keys, strings that stay equal
 * from one read to the next, and each row reads its item by its key.
 */
import { createMemo } from 'solid-js'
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
  return {
    keys,
    row: (key) => {
      const first = byKey().get(key)
      return createMemo<T>((last) => byKey().get(key) ?? last, first as T)
    },
  }
}
