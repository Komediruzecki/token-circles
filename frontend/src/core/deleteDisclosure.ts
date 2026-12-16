/**
 * What each delete does to the record of where its rows came from, said where the delete is
 * confirmed. An imported row keeps a record of the line it came from (shared/transactionSources.ts):
 *
 *   - deleting one imported transaction, or a selection, keeps a small record, so the next import
 *     skips the row; Import again on the Import page (features/import/DeletedRows.tsx) lifts it;
 *   - Delete all transactions and undoing an import remove the records, so importing again brings
 *     the rows back;
 *   - clearing a profile, deleting it and resetting everything remove the records and every
 *     transfer decision with the rest;
 *   - a row typed in the app has no record.
 *
 * One place for every line, so each dialog and its test read the same words.
 */
import { DELETED_ROWS_LIST } from '../../../shared/transactionSources'

/**
 * Whether a transaction came from an import: an import stamps its rows with the batch's id, and
 * each such row keeps a record of the line it came from. A row typed in the app has neither.
 */
export function isImported(row: { import_id?: unknown }): boolean {
  return typeof row.import_id === 'string' && row.import_id !== ''
}

/** Where the list of deleted imported rows is, as the lines below name it. */
export const DELETED_ROWS_PLACE = `${DELETED_ROWS_LIST}, on the Import page`

/**
 * The line a transaction delete confirms with: `imported` of the `count` rows being deleted came
 * from an import.
 */
export function transactionDeleteLine(count: number, imported: number): string {
  if (imported <= 0) {
    return count === 1
      ? 'It was typed in the app, so nothing about it is kept.'
      : 'They were typed in the app, so nothing about them is kept.'
  }
  const where = `use Import again under ${DELETED_ROWS_PLACE}.`
  if (count === 1) return `The next import skips this row. To let it import again, ${where}`
  if (imported === count) {
    return `The next import skips these ${count} rows. To let them import again, ${where}`
  }
  return imported === 1
    ? `The next import skips the imported one. To let it import again, ${where}`
    : `The next import skips the ${imported} imported ones. To let them import again, ${where}`
}

/**
 * Delete all transactions (Danger Zone). The balance checks stay, and the rows they counted come
 * back without waiting at them (shared/balanceAnchors.ts agreesWithRows): the contract scenario
 * "Delete all transactions keeps the checks, and importing the same file again holds nothing"
 * proves it in both runtimes.
 */
export const DELETE_ALL_LINE =
  "This permanently removes every transaction. The next import brings imported rows back, but not your edits to them. Your balance checks stay, and the rows they counted come back without waiting at them. A Google Sheet's next import opens Map columns first, so you can check its choices."

/** Undoing an import (Recent Imports). */
export const UNDO_IMPORT_LINE =
  'Importing the file again brings them back, rows you deleted from it included.'

/** Deleting an account (Accounts). */
export const ACCOUNT_DELETE_LINE =
  'Only an account with no transactions can be deleted, so move or delete its transactions first. Imported rows you deleted from it stay skipped on the next import; Import again on the Import page lets them back in.'

/**
 * Clearing a profile's data (Danger Zone). It keeps the profile's settings, its import rules and
 * the choices each sheet's last import made (maff, 14 Dec): the contract scenario "Clear Profile
 * Data keeps the import rules and the choices and deletes the saved sheets" proves it in both
 * runtimes. It marks each sheet's choices to check, as Delete all transactions does: the scenario
 * "Delete all and Clear Profile Data mark every remembered sheet to check" proves it.
 */
export const CLEAR_PROFILE_LINE =
  "This permanently deletes every transaction, budget, category, account and saved sheet in this profile, with the records of deleted imported rows and every transfer decision, so the next import brings every row in again. The profile keeps its settings, its import rules and the import choices it remembers for each sheet. Each sheet's next import opens Map columns first, so you can check them. This cannot be undone."

/** Deleting a profile (Danger Zone). */
export const DELETE_PROFILE_LINE =
  'This permanently deletes the profile with all of its transactions, accounts, saved sheets, import rules, remembered import choices and settings, the records of deleted imported rows and every transfer decision. This cannot be undone.'

/** Resetting all data (Danger Zone). */
export const RESET_ALL_LINE =
  'This permanently erases everything across all profiles, the records of deleted imported rows and every transfer decision included. There is no recovery.'
