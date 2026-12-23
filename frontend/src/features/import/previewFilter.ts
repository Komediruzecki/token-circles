/**
 * The import preview's row filter. The table can be narrowed to the rows the import adds, or to
 * the rows behind one group of "What the import found": rows waiting for a fix, rows read
 * differently from their Type column, moves recorded from both accounts, rows changed in the sheet
 * since they came in, rows already in the app, and repeats within the import.
 * Framework-free, so it is testable without a reactive root.
 */

export type PreviewFilter =
  | 'all'
  | 'new'
  | 'changed'
  | 'waiting'
  | 'read-differently'
  | 'mirrored'
  | 'existing'
  | 'duplicates'

/**
 * The rows behind each filter but `all`, as indices into the preview's rows. `new` is the rows the
 * import inserts: a dry run of the rows it sends, mapped back to the preview's rows.
 */
export type PreviewRowSets = Record<Exclude<PreviewFilter, 'all'>, readonly number[]>

/**
 * Indices into the preview's rows that the active filter shows, ascending, so slicing them for
 * pagination keeps the sheet's order. `all` shows every row.
 */
export function visibleRowIndices(
  filter: PreviewFilter,
  rowCount: number,
  sets: PreviewRowSets
): number[] {
  const all = Array.from({ length: rowCount }, (_, i) => i)
  if (filter === 'all') return all
  const wanted = new Set(sets[filter])
  return all.filter((i) => wanted.has(i))
}

/** How many rows each filter shows, for the filter's buttons. A row counts once per filter. */
export function filterCounts(
  rowCount: number,
  sets: PreviewRowSets
): Record<PreviewFilter, number> {
  const count = (indices: readonly number[]) =>
    new Set(indices.filter((i) => i >= 0 && i < rowCount)).size
  return {
    all: rowCount,
    new: count(sets.new),
    changed: count(sets.changed),
    waiting: count(sets.waiting),
    'read-differently': count(sets['read-differently']),
    mirrored: count(sets.mirrored),
    existing: count(sets.existing),
    duplicates: count(sets.duplicates),
  }
}
