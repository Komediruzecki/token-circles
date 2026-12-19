/**
 * What a caller does when a create it needs the answer of was saved but its answer was lost
 * (core/apiError.ts `isAnswerLost`): find the row again, or say what is not known. Never act on an
 * id that is not there (round 3 of #894, R3-2).
 *
 * Outside the entry chunk: the screens that create things import it.
 */
import { isAnswerLost } from './apiError'

/**
 * `answer` when it arrived; else the row the create made, read again: the newest row of
 * `readList()` that `matches` picks (rows are numbered as they are made, so the highest id is the
 * one just saved). Null when none matches or the list can't be read either.
 */
export async function createdRow<A extends { id: number }, R extends { id: number }>(
  answer: A,
  readList: () => Promise<readonly R[]>,
  matches: (row: R) => boolean
): Promise<A | R | null> {
  if (!isAnswerLost(answer) && Number.isInteger(answer.id)) return answer
  const rows = await readList().catch(() => null)
  if (rows === null) return null
  let newest: R | null = null
  for (const row of rows) {
    if (matches(row) && (newest === null || row.id > newest.id)) newest = row
  }
  return newest
}

/** What a screen says when `thing` was saved but can't be shown: the answer and the list failed. */
export function savedButNotShown(thing: string): string {
  return `${thing} was saved, but Token Circles didn't send it back, so this screen can't show it yet. Reload to see it.`
}
