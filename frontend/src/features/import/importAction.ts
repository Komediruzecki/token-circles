/**
 * The import's one action: "Import N new rows", and how many transactions the rows changed in the
 * sheet update ("Import 3 new rows, update 2"; "Update 2 transactions" alone). It imports the ticked rows inside the date range,
 * and N is what a dry run of exactly those rows says the import inserts (importFlow's send-set
 * count). Every button that runs that import takes its label and state from here: the preview
 * step, Connected sources' preview, setup's first import and a bank statement's summary.
 * Framework-free, so it is testable without a reactive root.
 */
import { formatNumber } from '../../../../shared/i18n/format'
import { IMPORT_ACTION } from './importAction.messages'

export interface ImportActionInput {
  /** The rows the import inserts, from the send set's dry run. Null until the first answer. */
  newRows: number | null
  /** Transactions the send set changes, their rows changed in the sheet (shared/editedRows.ts). */
  changedRows?: number
  /** The send set's dry run failed or did not say which rows it inserts: no count to show. */
  countFailed?: boolean
  /** The send set's dry run would still link rows into transfers, book pending ones or hold rows
   * at a balance check, so an import with no new rows still changes something. */
  otherChanges: boolean
  /** A recount is on its way: the label stays, the button waits for it. */
  counting: boolean
  /** The import itself is running. */
  importing: boolean
}

export interface ImportAction {
  label: string
  disabled: boolean
}

export function importAction(input: ImportActionInput): ImportAction {
  const waits = input.counting || input.importing
  // Without a count the button still does what it always did, import the ticked rows, and says
  // that instead of a number. The import itself still skips rows already in the app.
  if (input.countFailed) return { label: IMPORT_ACTION.selected, disabled: waits }
  if (input.newRows === null) return { label: IMPORT_ACTION.counting, disabled: true }
  const changed = input.changedRows ?? 0
  if (input.newRows > 0) {
    const n = formatNumber(input.newRows)
    const label =
      changed > 0
        ? IMPORT_ACTION.rowsAndUpdate(input.newRows, { n, changed: formatNumber(changed) })
        : IMPORT_ACTION.rows(input.newRows, { n })
    return { label, disabled: waits }
  }
  if (changed > 0) {
    return { label: IMPORT_ACTION.update(changed, { n: formatNumber(changed) }), disabled: waits }
  }
  if (input.otherChanges) return { label: IMPORT_ACTION.noNewRows, disabled: waits }
  return { label: IMPORT_ACTION.nothing, disabled: true }
}
