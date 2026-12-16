/**
 * The notice after a restore that brought a shared profile back private (worker/src/backup.ts
 * RestoreSummary.profiles_made_private). A restore never makes a household, so a profile the
 * backup shared goes back to its household only while that household exists and the person
 * restoring is in it; otherwise it comes back private, and the person is told which.
 *
 * Settings reloads the page once a restore is done, so the names cross the reload in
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

/** Keep the names for Settings after the reload. None, nothing kept. */
export function keepRestoreNotice(names: readonly string[]): void {
  if (names.length === 0) return
  try {
    sessionStorage.setItem(KEY, JSON.stringify(names))
  } catch {
    // No storage, no notice: the restore itself is done either way.
  }
}

/** The notice waiting from a restore, taken once, or null. A kept value that names no one is dropped. */
export function takeRestoreNotice(): string | null {
  try {
    const kept = sessionStorage.getItem(KEY)
    if (kept === null) return null
    sessionStorage.removeItem(KEY)
    const parsed: unknown = JSON.parse(kept)
    const names = Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === 'string' && name !== '')
      : []
    return madePrivateNotice(names)
  } catch {
    return null
  }
}
