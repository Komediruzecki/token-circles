// The categories an import works out for the rows that came without one (shared/filing), as the
// preview reads them from its dry run.
import type { ImportFiling, RowFiling } from '../../../../shared/filing/planFiling'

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

/** What a dry run says about the ledger the rows were weighed against. */
export type FilingFacts = Pick<ImportFiling, 'learnedFrom' | 'usual' | 'teach'>

export const NO_FACTS: FilingFacts = { learnedFrom: 0, usual: { expense: [], income: [] } }

export function factsOf(
  answer: { filing?: Partial<ImportFiling> } | null | undefined
): FilingFacts {
  const filing = answer?.filing
  return {
    learnedFrom: filing?.learnedFrom ?? 0,
    usual: { ...NO_FACTS.usual, ...filing?.usual },
    // What the words of its payees can teach (shared/filing/teach.ts).
    ...(filing?.teach ? { teach: filing.teach } : {}),
  }
}
