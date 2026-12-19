/**
 * "Keep my data in this browser only", on the setup wizard's first screen of a signed-in account.
 *
 * The switch reloads into this browser's local workspace, which may already hold something: the
 * demo's example profiles, or profiles the person made on an earlier visit. What the confirm says
 * depends on which, so the workspace is read before the switch (readLocalWorkspace). The read
 * opens the local database as it is, at whatever version it has, reads the profile names and
 * closes it: it never seeds the examples, upgrades the database, or creates one that was not there.
 *
 * Over the examples, setup opens on the space step after the reload (onboardingStore.ts,
 * LOCAL_SETUP_PENDING_KEY), where the person names a space of their own and chooses whether the
 * examples stay (examplesChoiceNote).
 */
import { apiFetch } from '../../core/apiFetch'
import { isExampleProfileName } from '../../core/demoMode'

/** The local database, as core/storage/idb.ts names it. */
export const LOCAL_DATABASE = 'finance-manager'

/** What this browser's local workspace holds, as far as the switch needs to know. */
export type LocalWorkspace =
  /** It could not be read: the browser lists no databases, or the read failed. */
  | { kind: 'unknown' }
  /** No local database, or one with no profile in it. */
  | { kind: 'none' }
  /** Only the demo's example profiles. */
  | { kind: 'examples' }
  /**
   * At least one profile of the person's own: their names and ids, oldest first. The switch opens
   * the app on the first id, not on an example beside it.
   */
  | { kind: 'own'; names: string[]; ids: number[] }

interface StoredProfile {
  id?: unknown
  name?: unknown
}

/** Sort the stored profiles into what the switch needs to know. */
export function classifyLocalProfiles(rows: readonly StoredProfile[]): LocalWorkspace {
  const named = rows
    .filter((p): p is { id: number; name: string } => typeof p.name === 'string')
    .filter((p) => typeof p.id === 'number')
    .sort((a, b) => a.id - b.id)
  if (named.length === 0) return { kind: 'none' }
  const own = named.filter((p) => !isExampleProfileName(p.name))
  if (own.length === 0) return { kind: 'examples' }
  return { kind: 'own', names: own.map((p) => p.name), ids: own.map((p) => p.id) }
}

/** Read the profiles of this browser's local workspace without changing anything in it. */
export async function readLocalWorkspace(
  factory: IDBFactory = window.indexedDB
): Promise<LocalWorkspace> {
  let listed: IDBDatabaseInfo[]
  try {
    listed = await factory.databases()
  } catch {
    return { kind: 'unknown' }
  }
  if (!listed.some((d) => d.name === LOCAL_DATABASE)) return { kind: 'none' }
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      // No version: the database opens as it is, and no upgrade runs.
      request = factory.open(LOCAL_DATABASE)
    } catch {
      resolve({ kind: 'unknown' })
      return
    }
    // Only a database that is not there asks for an upgrade here: it went between the listing and
    // the open. Opening it would create an empty one, so the creation is called off.
    request.onupgradeneeded = () => {
      request.transaction?.abort()
    }
    request.onerror = () => {
      resolve({ kind: 'unknown' })
    }
    request.onsuccess = () => {
      const db = request.result
      const done = (found: LocalWorkspace) => {
        db.close()
        resolve(found)
      }
      try {
        if (!db.objectStoreNames.contains('profiles')) {
          done({ kind: 'none' })
          return
        }
        const read = db.transaction('profiles', 'readonly').objectStore('profiles').getAll()
        read.onsuccess = () => {
          done(classifyLocalProfiles(read.result as StoredProfile[]))
        }
        read.onerror = () => {
          done({ kind: 'unknown' })
        }
      } catch {
        done({ kind: 'unknown' })
      }
    }
  })
}

/**
 * Leave the profile selection the reload into the local workspace opens on. The account's ids mean
 * nothing there: stale ones would make the profile picker read empty or heal onto the wrong profile
 * (as handleLogout's cleanup says). Over profiles of the person's own, the oldest is selected: the
 * confirm says they carry on with them, and App, left to pick, opens the lowest id, an example
 * where the examples are here too. Otherwise both keys go, and App picks.
 *
 * Only for the switch, just before its reload: App reads both keys at boot, so the write target
 * and the profile shown start out together. Mid-session the wizard selects a profile through App
 * (props.selectProfiles), never by writing these keys.
 */
export function leaveSelectionForLocalWorkspace(found: LocalWorkspace): void {
  if (found.kind === 'own') {
    localStorage.setItem('currentProfileId', String(found.ids[0]))
    localStorage.setItem('selectedProfileIds', JSON.stringify([found.ids[0]]))
    return
  }
  localStorage.removeItem('currentProfileId')
  localStorage.removeItem('selectedProfileIds')
}

const quoted = (name: string) => `"${name}"`

/** "a", "a and b", "a, b and c". */
function joined(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** The profiles of the person's own, named: three at most, then how many more. */
function ownProfiles(names: readonly string[]): string {
  if (names.length === 1) return `your profile ${quoted(names[0])}`
  if (names.length <= 3) return `your profiles ${joined(names.map(quoted))}`
  const more = names.length - 3
  return `your profiles ${names.slice(0, 3).map(quoted).join(', ')} and ${String(more)} more`
}

/** A profile as GET /api/profiles counts what is in it, in both runtimes. */
export interface ProfileCounts {
  transaction_count?: number | null
  account_count?: number | null
  budget_count?: number | null
}

/**
 * Whether a signed-in account holds anything of the person's: an account, a transaction or a
 * budget in any of its profiles. The switch to local-only leaves all of it on the Worker and
 * reloads into a local workspace that shows none of it, until Settings switches back to the cloud.
 * "Run setup again" over an account with data offered the switch all the same, so setup now
 * offers it only to an account that holds nothing yet.
 */
export function accountHoldsData(profiles: readonly ProfileCounts[]): boolean {
  return profiles.some(
    (p) => (p.transaction_count ?? 0) > 0 || (p.account_count ?? 0) > 0 || (p.budget_count ?? 0) > 0
  )
}

/** The local-only confirm: the question as its heading, and a short line each for the rest. */
export interface LocalOnlyQuestion {
  title: string
  lines: string[]
}

/**
 * What the switch asks, for what this browser's local workspace holds. Only a signed-in account is
 * asked, and only while it holds nothing (accountHoldsData), and the account stays: the switch
 * turns its first-week mails off (stopFirstWeekMails), so the question says both (3 Nov review
 * A3). `accountEmpty` is whether this is the account's first setup with nothing made yet; run again,
 * it stays as it is. On a phone it was one paragraph of six lines (review D5): the question heads
 * the dialog, and over a fresh workspace two short lines say the rest.
 */
export function localOnlyQuestion(found: LocalWorkspace, accountEmpty: boolean): LocalOnlyQuestion {
  const title = 'Keep your data in this browser only?'
  const cloud = 'Nothing syncs to the cloud, and Settings can switch back.'
  const account = accountEmpty
    ? 'Your account stays empty and sends no first-week mails.'
    : 'Your account stays as it is and sends no first-week mails.'
  switch (found.kind) {
    case 'none':
      return { title, lines: [cloud, account] }
    case 'examples':
      return {
        title,
        lines: [
          "This browser has the demo's example profiles. Next you name a space of your own and choose whether they stay.",
          cloud,
          account,
        ],
      }
    case 'own':
      return {
        title,
        lines: [
          `This browser already has a local workspace with ${ownProfiles(found.names)}. You carry on with it.`,
          cloud,
          account,
        ],
      }
    default:
      return {
        title,
        lines: [
          'If this browser already has a local workspace, you carry on with that one.',
          cloud,
          account,
        ],
      }
  }
}

/** How long the switch waits for the Worker to turn the first-week mails off. */
export const FIRST_WEEK_OFF_WAIT_MS = 5000

/**
 * Turn the signed-in account's first-week mails off, before the switch leaves it: the account
 * stays, and without this its day-2 and day-7 mails still came (3 Nov review A3). Through the
 * Settings switch's own request, which no plan gates. Best effort: true when the Worker took it,
 * false when it refused, could not be reached or took longer than `waitMs`; it never throws, and
 * the switch goes ahead either way. Sent while the app still talks to the Worker: after
 * setStorageMode('serverless') the same request would go to the browser's own router.
 */
export async function stopFirstWeekMails(
  send: (url: string, init?: RequestInit) => Promise<Response> = apiFetch,
  waitMs: number = FIRST_WEEK_OFF_WAIT_MS
): Promise<boolean> {
  const stop = new AbortController()
  const timer = setTimeout(() => {
    stop.abort()
  }, waitMs)
  try {
    const answer = await send('/api/notifications/settings', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekOneMails: false }),
      signal: stop.signal,
    })
    return answer.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** The legend of the choice on the space step, over the example profiles. */
export const EXAMPLES_CHOICE_LEGEND = 'The example profiles'

/** What each answer to the choice does, said under it. */
export function examplesChoiceNote(choice: 'remove' | 'keep', names: readonly string[]): string {
  const them = names.length === 1 ? 'it' : 'them'
  return choice === 'remove'
    ? `Deletes ${joined(names)} and everything in ${them}: accounts, transactions, bills, budgets, people and balance checks.`
    : `${names.length === 1 ? 'It stays' : 'They stay'} in the profile switcher, beside your new space.`
}

/**
 * Said for profiles named after an example that the local database keeps as the person's
 * (exampleProfiles.ts): setup removes none of them.
 */
export function examplesKeptNote(names: readonly string[]): string {
  const one = names.length === 1
  return `${joined(names)} ${one ? 'stays' : 'stay'}. Setup can't tell ${one ? 'it' : 'them'} from a profile you made, so ${one ? 'it is' : 'they are'} kept as yours.`
}

/** Said when setup could not read which profiles are examples, so it removes none. */
export const EXAMPLES_NOT_READ =
  "Setup couldn't check which profiles are examples, so it removes none. Reload to try again, or remove them later in Settings, under Exports, in the Danger Zone."

/** Said when the space is saved and an example profile could not be removed. */
export const EXAMPLES_NOT_REMOVED =
  'Your space is saved, but the example profiles are still here. Remove them in Settings, under Exports, in the Danger Zone.'
