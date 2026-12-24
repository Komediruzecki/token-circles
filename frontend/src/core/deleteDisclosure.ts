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
 * One place for every line (deleteDisclosure.messages.ts), so each dialog and its test read the same
 * words. The contract holds both runtimes to what they promise:
 *
 *   - "Delete all transactions keeps the checks, and importing the same file again holds nothing":
 *     the rows the balance checks counted come back without waiting at them
 *     (shared/balanceAnchors.ts agreesWithRows);
 *   - "Clear Profile Data keeps the import rules and the choices and deletes the saved sheets" (maff,
 *     14 Dec);
 *   - "Delete all and Clear Profile Data mark every remembered sheet to check".
 */
import { DELETED_ROWS } from '../../../shared/transactionSources.messages'
import { DELETE_LINES } from './deleteDisclosure.messages'

/**
 * Whether a transaction came from an import: an import stamps its rows with the batch's id, and
 * each such row keeps a record of the line it came from. A row typed in the app has neither.
 */
export function isImported(row: { import_id?: unknown }): boolean {
  return typeof row.import_id === 'string' && row.import_id !== ''
}

/**
 * The line a transaction delete confirms with: `imported` of the `count` rows being deleted came
 * from an import.
 */
export function transactionDeleteLine(count: number, imported: number): string {
  if (imported <= 0) return DELETE_LINES.typed(count === 1 ? 'one' : 'more')
  const { list } = DELETED_ROWS
  return imported === count
    ? DELETE_LINES.imported(count, { list })
    : DELETE_LINES.someImported(imported, { list })
}
