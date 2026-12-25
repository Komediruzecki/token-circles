/**
 * What an import is called that has more to say than its file's name, or no file. The history keeps the
 * name it was given, in English, in both runtimes: also by the daily sync, by mail and by the API
 * (worker/src/import-sync.ts, import-email.ts and routes/v1.ts), so a screen that shows a kept name asks
 * here for its words. A file's own name comes back as it is.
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

/** The ones with a name of the person's in them. */
const NAMED_WITH: readonly (readonly [RegExp, (theirs: string) => string])[] = [
  [/^([1-9]\d*) statements$/, (n) => IMPORT_RESULT.statementCount(Number(n))],
  [/^Google Sheet \((.+)\)$/s, (tab) => IMPORT_RESULT.sheetTab({ tab })],
  [/^Email import \((.+)\)$/s, (file) => IMPORT_RESULT.email({ file })],
  [/^API import \((.+)\)$/s, (file) => IMPORT_RESULT.api({ file })],
]

/** The name of an import, as it was kept, in the words of the moment. */
export function importSourceName(kept: string): string {
  if (Object.hasOwn(NAMED, kept)) return NAMED[kept]()
  for (const [name, words] of NAMED_WITH) {
    const found = name.exec(kept)
    if (found) return words(found[1])
  }
  return kept
}
