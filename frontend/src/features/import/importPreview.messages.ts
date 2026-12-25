/**
 * The preview of an import (ImportPreviewStep.tsx): its counts and rows, what the import found
 * (ImportFindings.tsx), and the rows that match a payment or changed in the sheet (JoinPairs.tsx,
 * RowEdits.tsx).
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  totalRows: 'Total rows',
  // What a count counts, and the filter that lists those rows.
  rows: select({
    all: 'All',
    new: 'New',
    changed: 'Changed',
    waiting: 'Waiting for you',
    'read-differently': 'Read differently',
    linked: 'Linked moves',
    twice: 'Recorded twice',
    existing: 'Already in the app',
    duplicates: 'Repeats',
  }),
  rowsShown: 'Rows shown',
  close: 'Close preview',

  budgets: 'Backfill budgets from spending',
  budgetsInfo:
    "Sets each month's budget to what was spent that month, so the budget-vs-spent charts aren't empty for imported history. Overwrites any budgets you already set for those months.",
  dateRange: 'Date range',
  dateRangeAbout: 'About the date range',
  dateRangeInfo: 'Rows outside this period are skipped. Leave a side blank for no bound.',
  clear: 'Clear',
  from: 'From',
  to: 'To',
  // {n} of all the rows there are.
  outsideRange: plural({ other: '{n} of {total} rows outside this range will be skipped' }),

  // The table. {n} is a row's number in the file, and {summary} its date, words and amount.
  selectAll: 'Select all rows',
  importRow: 'Import row {n}',
  importRowNamed: 'Import row {n}: {summary}',
  repeats:
    'Potential duplicate of an earlier row in this import. Imported by default; deselect if it is actually a duplicate.',
  repeatsRow:
    'Potential duplicate of row {n}. Imported by default; deselect if it is actually a duplicate.',
  repeatsRowNamed:
    'Potential duplicate of row {n}: {summary}. Imported by default; deselect if it is actually a duplicate.',
  // Small marks beside a row's box.
  repeatMark: 'dup',
  sameAsRow: '= row {n}',
  errorMark: 'err',
  linkMark: 'link',
  linkInfo:
    "Linked: the same move as another row, recorded from the other account. It joins that row's transfer instead of coming in on its own.",
  // Beside a cell that changed in the sheet, what the app has.
  was: 'was {value}',
  previous: 'Previous',
  page: 'Page {page} of {pages}',
  next: 'Next',

  // What the import found, summed up in its first line.
  found: 'What the import found',
  waitingRows: plural({ one: '{n} row waiting for you', other: '{n} rows waiting for you' }),
  differentRows: plural({ one: '{n} row read differently', other: '{n} rows read differently' }),
  linkedMoves: plural({ one: '{n} linked move', other: '{n} linked moves' }),
  movesTwice: plural({ one: '{n} move recorded twice', other: '{n} moves recorded twice' }),
  newCategoryCount: plural({ one: '{n} new category', other: '{n} new categories' }),
  newAccountCount: plural({ one: '{n} new account', other: '{n} new accounts' }),
  noteCount: plural({ one: '{n} note', other: '{n} notes' }),

  waiting: 'Waiting for you',
  waitingAbout: 'About rows waiting for you',
  waitingInfo: 'These rows stay out until they are fixed in the sheet.',
  // A row by its number, with its date and words when it has them, and what is said of it.
  rowSays: 'Row {n}: {reason}',
  rowNamedSays: 'Row {n} ({label}): {reason}',
  row: 'Row {n}',
  moreRows: '+{n} more',
  andMore: plural({ other: 'And {n} more.' }),

  readDifferently: 'Read differently from the Type column',

  // Moves between accounts. {dates} is one day or two, {from} and {to} are accounts.
  linkedTitle: 'Linked moves',
  twiceTitle: 'Moves recorded twice',
  onceEach: 'once from each account',
  pairHere:
    'Row {row}: {dates}, {amount} from {from} to {to}. The same move is already in the app.',
  pair: 'Rows {row} and {other}: {dates}, {amount} from {from} to {to}.',
  linkedHere:
    'Row {row} ({dates}, {amount} from {from} to {to}) joins the same move already in the app.',
  linked: 'Rows {row} and {other} ({dates}, {amount} from {from} to {to}) import as one transfer.',
  showFewer: 'Show fewer',
  showAll: 'Show all {n}',
  importBoth: 'Import both rows of each pair',
  linkEach: 'Link each pair into one transfer',

  willCreate: 'Will be created',
  newCategories: 'New categories',
  newCategoriesAbout: 'About new categories',
  newCategoriesInfo: 'A row whose category you untick imports without one.',
  newAccounts: 'New accounts',

  notes: 'Notes',
  allHere: plural({
    other:
      'Everything here was already imported: all {n} rows match transactions in the app, so importing again adds nothing.',
  }),
  someHere: plural({
    other:
      '{n} of {total} rows are already in the app, so they are skipped. Importing again never adds a second copy.',
  }),
  repeatRows: plural({
    one: '{n} row repeats an earlier row of this import exactly.',
    other: '{n} rows repeat an earlier row of this import exactly.',
  }),
  repeatsUnticked: 'They are unticked, since overlapping statements repeat rows.',
  repeatsImport:
    'They all import, because a sheet lists real repeats this way, like two card fees on one day.',
  aboutThis: 'About this import',
  withChanges: 'Imported with changes: check these rows',

  // A row beside the payment it matches, or beside what it said before.
  lineFrom: select({ statement: 'Statement', sheet: 'Sheet', file: 'File' }),
  youAdded: 'You added',
  becomes: 'becomes',
  samePayment: 'Same payment',
  twoPayments: 'Two payments',
  joinAll: 'Join all',
  joinNone: 'Join none',
  changedInSheet: 'Changed in your sheet',
} as const

export type ImportPreviewMessages = typeof EN
export const IMPORT_PREVIEW = /* @__PURE__ */ defineCopy('i18n:import-preview', EN)
