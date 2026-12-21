/**
 * The notice after a restore that brought a shared profile back private (worker/src/backup.ts
 * RestoreSummary.profiles_made_private), or brought receipts back without their file
 * (RestoreSummary.receipts_without_file). A restore never makes a household, so a profile the
 * backup shared goes back to its household only while that household exists and the person
 * restoring is in it; otherwise it comes back private, and the person is told which. A receipt
 * whose file in the backup had no bytes comes back with none, and the notice says how many.
 *
 * Settings reloads the page once a restore is done, so what it says crosses the reload in
 * sessionStorage, the way the notice after a sign-in does (accessCleared.ts), and Settings shows
 * the notice once when it opens again.
 */

const KEY = 'tc:restore-made-private'

/** "a", "a and b", "a, b and c". */
function listed(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The notice for the profiles that came back private, or null when none did. */
export function madePrivateNotice(names: readonly string[]): string | null {
  if (names.length === 0) return null
  const one = names.length === 1
  const where = one
    ? 'the household it was shared with is'
    : 'the households they were shared with are'
  return (
    `${listed(names)} came back private: ${where} gone, or you're no longer a member. ` +
    `You can share ${one ? 'it' : 'them'} again under Multi-user households & sharing.`
  )
}

/** The line for the receipts that came back without their file, or null when none did. */
export function receiptsWithoutFileNotice(count: number): string | null {
  if (!Number.isInteger(count) || count < 1) return null
  return count === 1
    ? '1 receipt came back without its file.'
    : `${count} receipts came back without their file.`
}

/** What a restore leaves for Settings to say after the reload. */
interface Kept {
  madePrivate: string[]
  receiptsWithoutFile: number
}

/** Keep what to say for Settings after the reload. Nothing to say, nothing kept. */
export function keepRestoreNotice(names: readonly string[], receiptsWithoutFile = 0): void {
  if (names.length === 0 && receiptsWithoutFile < 1) return
  const kept: Kept = { madePrivate: [...names], receiptsWithoutFile }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    // No storage, no notice: the restore itself is done either way.
  }
}

/**
 * The notice waiting from a restore, taken once, or null. A kept value that says nothing is
 * dropped. A list of names alone is what this kept before it said receipts too.
 */
export function takeRestoreNotice(): string | null {
  try {
    const kept = sessionStorage.getItem(KEY)
    if (kept === null) return null
    sessionStorage.removeItem(KEY)
    const parsed: unknown = JSON.parse(kept)
    const value = (Array.isArray(parsed) ? { madePrivate: parsed } : parsed) as Partial<
      Record<keyof Kept, unknown>
    > | null
    const names = Array.isArray(value?.madePrivate)
      ? value.madePrivate.filter((name): name is string => typeof name === 'string' && name !== '')
      : []
    const lines = [
      madePrivateNotice(names),
      receiptsWithoutFileNotice(Number(value?.receiptsWithoutFile ?? 0)),
    ].filter((line): line is string => line !== null)
    return lines.length === 0 ? null : lines.join(' ')
  } catch {
    return null
  }
}
