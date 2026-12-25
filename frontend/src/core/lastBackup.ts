/**
 * When the last full backup of this browser's data was made, for Settings, Data.
 *
 * The date is the backup's own: the `export_date` the file carries. The full backup writes it here
 * as it is saved, and a restore writes the date of the file it restored, so after a restore the row
 * says how old the data's last copy is. An export of one kind (a CSV of transactions) is not a
 * backup and writes nothing: it cannot bring the data back.
 *
 * Kept in localStorage, beside the data it speaks of: never in the database, whose next backup would
 * carry the date of the one before it. Local-first only; a signed-in account's data is on the
 * server.
 */
import { createSignal } from 'solid-js'
import { dayOfMoment, parseMoment } from '../../../shared/dateFormat'
import { dayText } from '../utils/dayText'
import { BACKUP } from './backup.messages'

export const LAST_BACKUP_KEY = 'finance_last_backup'

function stored(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY)
  } catch {
    return null
  }
}

const [lastBackupSignal, setLastBackup] = createSignal<string | null>(stored())

/** The last backup's date as the file has it, or null when there is none. Reactive. */
export const lastBackup: () => string | null = lastBackupSignal

const isMoment = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && !Number.isNaN(parseMoment(value).getTime())

/** The `export_date` in a backup file's first bytes, or null. It comes second in the file. */
export function backupDateIn(head: string): string | null {
  const found = /"export_date"\s*:\s*"([^"]{1,64})"/.exec(head)?.[1]
  return isMoment(found) ? found : null
}

/** Records a backup's date: one just saved, or the one a restore brought back. */
export function recordBackup(exportDate: unknown): void {
  if (!isMoment(exportDate)) return
  setLastBackup(exportDate)
  try {
    localStorage.setItem(LAST_BACKUP_KEY, exportDate)
  } catch {
    // Storage refused: the row shows it until the page reloads.
  }
}

/** Forgets it, when everything here is erased: no backup holds what comes next. */
export function forgetLastBackup(): void {
  setLastBackup(null)
  try {
    localStorage.removeItem(LAST_BACKUP_KEY)
  } catch {
    // As above.
  }
}

/** "22 Dec", "31 Dec 2025" on the person's calendar, or "None yet". */
export function lastBackupText(at: string | null): string {
  const day = at === null ? '' : dayOfMoment(at)
  return day === '' ? BACKUP.none : dayText(day)
}
