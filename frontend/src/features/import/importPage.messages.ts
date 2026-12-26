/**
 * The Import page around its steps (../Import.tsx): the way back to setup (SetupStrip.tsx), the
 * imports so far, and the rows deleted since (DeletedRows.tsx).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Import',
  balanceNotSet: "Couldn't set your account's balance today. Accounts can set it.",
  toCheck: 'Transfers to check',
  toCheckCount: plural({
    one: '{n} transfer item is waiting for your review.',
    other: '{n} transfer items are waiting for your review.',
  }),
  reviewTransfers: 'Review transfers',
  processing: 'Processing your data…',
  done: 'Import complete!',
  doneAbout: 'Transactions have been successfully imported.',
  more: 'Import more',

  // Setup, waiting for a statement.
  setupWaits: 'Setup is waiting for this statement',
  setupWaitsAbout: 'Import it here, then go back and finish setting up.',
  setupIn: plural({ one: '{n} transaction is in', other: '{n} transactions are in' }),
  setupInAbout: 'Setup looks through them for subscriptions next.',
  setupBack: 'Back to setup',
  setupFinished: 'Setup is already finished, here or on another device.',
  setupUnread: "Couldn't reach your account to reopen setup. Try again in a moment.",

  // The imports so far. An import with no name of its own is `unnamed`.
  recent: 'Recent imports',
  unnamed: 'Import',
  // Counts in brackets after its day, with commas between them. A count keeps its word on its line.
  imported: plural({ other: '{n}\u00a0imported' }),
  updated: plural({ other: '{n}\u00a0updated' }),
  joined: plural({ other: '{n}\u00a0joined' }),
  skipped: plural({ other: '{n}\u00a0duplicates skipped' }),
  // Opened, a line for each. {names} is a list of names.
  importedLine: 'Transactions imported: {n}',
  updatedLine: 'Transactions updated from your sheet: {n}',
  joinedLine: 'Joined payments you added: {n}',
  skippedLine: 'Duplicates skipped: {n}',
  accountsLine: 'Accounts created: {n}',
  accountsNamedLine: 'Accounts created: {n} ({names})',
  categoriesLine: 'Categories created: {n}',
  categoriesNamedLine: 'Categories created: {n} ({names})',
  invalidLine: 'Rows skipped as invalid: {n}',
  leftOutLine: 'Rows left out as the second record of a move between your accounts: {n}',
  linkedLine: "Rows linked into a transfer as the other account's record of the move: {n}",
  toCheckLine: 'Pairs of rows left in the transfers to check: {n}',
  uncategorisedLine: 'Rows without a category: {n}',
  warningsLine:
    'Rows imported with a warning: {n} (a missing date filled in as today, or an amount rounded to cents)',

  // Deleting one.
  delete: 'Delete import',
  deleteAsk: 'Delete this import: "{name}"?',
  deleteRemoves: plural({
    one: 'This removes the {n} transaction it created and recomputes balances.',
    other: 'This removes the {n} transactions it created and recomputes balances.',
  }),
  deleteKeeps: plural({
    one: 'The one it updated from your sheet keeps the change.',
    other: 'The {n} it updated from your sheet keep their changes.',
  }),
  notDeleted: 'Could not delete import',
  deletedAll: 'Deleted this import and the transactions it brought in.',
  deletedOld: 'No linked transactions to remove (older import); log entry cleared',
  deleted: plural({
    one: 'Removed {n} transaction from this import',
    other: 'Removed {n} transactions from this import',
  }),

  // Imported rows the person deleted.
  deletedRowsAbout: 'About deleted rows',
  deletedRowsInfo:
    'You deleted these imported transactions, so every import leaves them out. Import again lets a row back in: the next import of its file or sheet brings it back as a new transaction. Nothing is imported until then.',
  again: 'Import again',
  againNamed: 'Import again: {description}, {day}',
  // Stands for the description of a row that has none.
  row: 'row',
  working: 'Working…',
  showMore: plural({ other: 'Show {n} more' }),
  allAgain: 'Import all again',
  allAgainAsk: plural({
    one: 'Let all {n} deleted row import again?',
    other: 'Let all {n} deleted rows import again?',
  }),
  allAgainAbout: 'The next import of their files or sheets brings them back as new transactions.',
  comesBack: '{description} comes back with the next import of its file or sheet.',
  comeBack: plural({
    one: '{n} row comes back with the next import of their files or sheets.',
    other: '{n} rows come back with the next import of their files or sheets.',
  }),
  notLetBack: 'Those rows could not be let back in. Try again.',
} as const

export type ImportPageMessages = typeof EN
export const IMPORT_PAGE = /* @__PURE__ */ defineCopy('i18n:import-page', EN)
