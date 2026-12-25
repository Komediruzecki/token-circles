/**
 * An import's result in a line, as the Import page heads its after-import card with it: "Imported 12
 * transactions (2 already imported, skipped)". Worked out here rather than read from the answer, so
 * that it's honest in both storage modes: rows the import had before are named, and an import with
 * nothing else says so instead of "Imported 0". Framework-free.
 */
import { IMPORT_RESULT } from './importResult.messages'

export interface ImportCounts {
  imported: number
  /** Transactions changed with the rows of the sheet. */
  edited: number
  /** Rows that joined a payment the person added, with no row of their own. */
  joined: number
  /** Rows an earlier import brought in. */
  existed: number
  invalid: number
  /** Rows linked into another row's transfer. */
  linked: number
  /** Pairs of rows left in the transfers to check. */
  toCheck: number
  /** Rows this import left waiting at a balance check, and those an earlier one did. */
  waiting: number
  alreadyWaiting: number
  /** Rows dated outside the range picked. */
  outsideDates: number
}

type Fact = readonly [n: number, text: (n: number) => string]

export function importResultText(counts: ImportCounts): string {
  const { imported, edited, joined, existed } = counts
  const listed = (facts: readonly Fact[]) =>
    facts
      .filter(([n]) => n > 0)
      .map(([n, text]) => text(n))
      .join(', ')
  // The same counts end both lists.
  const rest: readonly Fact[] = [
    [counts.invalid, IMPORT_RESULT.invalid],
    [counts.linked, IMPORT_RESULT.linked],
    [counts.toCheck, IMPORT_RESULT.toCheck],
    [counts.waiting, IMPORT_RESULT.waiting],
    [counts.alreadyWaiting, IMPORT_RESULT.alreadyWaiting],
    [counts.outsideDates, IMPORT_RESULT.outsideDates],
  ]
  if (joined > 0 || edited > 0) {
    const added = imported > 0 || joined > 0 ? [IMPORT_RESULT.added(imported)] : []
    const facts = listed([
      [edited, IMPORT_RESULT.updated],
      [joined, IMPORT_RESULT.joined],
      [existed, IMPORT_RESULT.alreadyHere],
      ...rest,
    ])
    return IMPORT_RESULT.facts({ facts: [...added, facts].join(', ') })
  }
  if (
    imported === 0 &&
    existed > 0 &&
    counts.linked === 0 &&
    counts.alreadyWaiting === 0 &&
    counts.waiting === 0
  ) {
    return IMPORT_RESULT.allHere(existed)
  }
  const facts = listed([[existed, IMPORT_RESULT.alreadyImported], ...rest])
  return facts ? IMPORT_RESULT.importedWith(imported, { facts }) : IMPORT_RESULT.imported(imported)
}
