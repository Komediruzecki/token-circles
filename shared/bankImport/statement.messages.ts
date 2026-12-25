/** What the reader of a bank's statement says of a file (process.ts, parse.ts, adapters/ynab.ts). */
import { defineCopy, plural } from '../i18n/copy';

const EN = {
  // A note of the file's reader, one of those below.
  noteOnFile: '{file}: {note}',
  unknownBank: '{file}: unknown bank, skipped',
  noTarget: '{file}: no target account chosen, using "{account}"',
  newAccounts:
    '{file}: transfers name accounts you do not have yet: {names}. The import creates them as new accounts.',

  noBank: 'Could not detect the bank for this file',
  spreadsheet: 'This statement is a spreadsheet, which this importer cannot read here',

  tooWide: plural({
    one: '{n} row was skipped because it has more cells than the header: an amount with a comma that is not in quotes is the usual cause.',
    other:
      '{n} rows were skipped because they have more cells than the header: an amount with a comma that is not in quotes is the usual cause.',
  }),
  undated: plural({
    one: '{n} row was skipped because its date could not be read.',
    other: '{n} rows were skipped because their date could not be read.',
  }),
  // Categories that have an account's name, one or several.
  clash:
    'The category {name} has the name of an account, so its rows were categorized by your rules instead.',
  clashes:
    'The categories {names} have the names of accounts, so their rows were categorized by your rules instead.',
} as const;

export type StatementMessages = typeof EN;
export const STATEMENT = /* @__PURE__ */ defineCopy('i18n:statement', EN);
