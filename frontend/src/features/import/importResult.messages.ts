/** An import's result in a line, and the names of where it came from (importResult.ts, importSourceName.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // Nothing new came in.
  allHere: plural({
    one: 'No new transactions. Its one row was imported before, so it was skipped.',
    other: 'No new transactions. All {n} rows were imported before, so they were skipped.',
  }),
  imported: plural({ one: 'Imported {n} transaction', other: 'Imported {n} transactions' }),
  // {facts} is a list of the counts below, with commas.
  importedWith: plural({
    one: 'Imported {n} transaction ({facts})',
    other: 'Imported {n} transactions ({facts})',
  }),
  // The list by itself, when rows changed or joined what was here.
  facts: '{facts}.',

  added: plural({ other: '{n} added' }),
  updated: plural({ other: '{n} updated' }),
  joined: plural({ other: '{n} joined' }),
  alreadyHere: plural({ other: '{n} already here' }),
  alreadyImported: plural({ other: '{n} already imported, skipped' }),
  invalid: plural({ other: '{n} invalid' }),
  linked: plural({ one: '{n} linked into a transfer', other: '{n} linked into transfers' }),
  toCheck: plural({ one: '{n} pair to check', other: '{n} pairs to check' }),
  waiting: plural({ other: '{n} waiting at a balance check' }),
  alreadyWaiting: plural({ other: '{n} already waiting at a balance check' }),
  outsideDates: plural({ other: '{n} outside date range' }),

  // Where an import came from, when no file names it.
  upload: 'File upload',
  statements: 'Bank statements',
  statementCount: plural({ one: '{n} statement', other: '{n} statements' }),
  pasted: 'Pasted CSV',
  sheet: 'Google Sheet',
  sheetTab: 'Google Sheet ({tab})',
  sheetDaily: 'Google Sheet (daily sync)',
  // Of a file that came by mail, or through the API.
  email: 'Email import ({file})',
  api: 'API import ({file})',
} as const

export type ImportResultMessages = typeof EN
export const IMPORT_RESULT = /* @__PURE__ */ defineCopy('i18n:import-result', EN)
