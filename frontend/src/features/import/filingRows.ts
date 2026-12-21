// The categories an import works out for the rows that came without one (shared/filing), as the
// preview reads them from its dry run.
import type { RowFiling } from '../../../../shared/filing/planFiling'

/** The cell of a row that comes in without a category. */
export const NO_CATEGORY = 'No category'

/**
 * A dry run's filing by the preview's row. `rowOf` turns the index of a row it was sent into the
 * preview's: it is sent the ticked rows only.
 */
export function filingByRow(
  answer: { filing?: { rows?: unknown } } | null | undefined,
  rowOf: (index: number) => number | undefined
): Map<number, RowFiling> {
  const rows = new Map<number, RowFiling>()
  const given = answer?.filing?.rows
  if (!Array.isArray(given)) return rows
  for (const row of given as RowFiling[]) {
    const at = rowOf(row.index)
    if (at !== undefined) rows.set(at, { ...row, index: at })
  }
  return rows
}
