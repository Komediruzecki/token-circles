/**
 * What an import is called where no file names it. The history keeps the name it was given, in English,
 * in both runtimes and by the daily sync (worker/src/import-sync.ts), so a screen that shows a kept name
 * asks here for its words: a file's own name comes back as it is.
 */
import { IMPORT_RESULT } from './importResult.messages'

/** The names an import is kept under. They are data: they never change with the language. */
export const KEPT_SOURCE = {
  upload: 'File upload',
  statements: 'Bank statements',
  pasted: 'Pasted CSV',
  sheet: (tab: string) => (tab ? `Google Sheet (${tab})` : 'Google Sheet'),
  statementCount: (n: number) => `${n} statements`,
} as const

const NAMED: Readonly<Record<string, () => string>> = {
  [KEPT_SOURCE.upload]: () => IMPORT_RESULT.upload,
  [KEPT_SOURCE.statements]: () => IMPORT_RESULT.statements,
  [KEPT_SOURCE.pasted]: () => IMPORT_RESULT.pasted,
  [KEPT_SOURCE.sheet('')]: () => IMPORT_RESULT.sheet,
  'Google Sheet (daily sync)': () => IMPORT_RESULT.sheetDaily,
}

/** The name of an import, as it was kept, in the words of the moment. */
export function importSourceName(kept: string): string {
  if (Object.hasOwn(NAMED, kept)) return NAMED[kept]()
  const count = /^(\d+) statements$/.exec(kept)
  if (count) return IMPORT_RESULT.statementCount(Number(count[1]))
  const tab = /^Google Sheet \((.+)\)$/s.exec(kept)
  return tab ? IMPORT_RESULT.sheetTab({ tab: tab[1] }) : kept
}
