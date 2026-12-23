/**
 * tabSync: a write in one tab refreshes the app's other open tabs.
 *
 * WHY THIS EXISTS. Every page stays mounted with the data it fetched, and core/dataVersions.ts
 * tells it when a write in the same tab changed that data. Nothing told the other tabs. A second
 * tab refetched only after it had been away for a minute (core/dataRevalidation.ts), so it kept
 * showing bills already removed elsewhere, and an editor opened there filled from that old list.
 *
 * WHAT IT DOES. After this tab delivers a write, it posts the entity names the write invalidates
 * (the same names `tagsForPath` gives its own counters) on a BroadcastChannel. Every other tab of
 * the same owner bumps those counters, so the page in view refetches and a hidden page catches up
 * when it is shown: the path a write in that tab already takes. Local-first is covered as well,
 * where the tabs share one IndexedDB but each keeps its own lists in memory.
 *
 * WHO HEARS IT. The channel is named for the owner: a signed-in account by id, or the browser's
 * local-first workspace. A message from another owner is ignored, and so is one about a profile the
 * receiving tab does not read: each tab reads the profiles it shows (core/apiProfileScope.ts), so
 * that is its own list, not the one the last switch in any tab wrote. The profile list is the
 * owner's, not a profile's (`OWNER_WIDE_TAGS`): a profile deleted, restored under a new id, no
 * longer shared or given a new base currency is heard by every tab, which then reads the list and
 * moves off a profile that went (App.tsx). Signing out closes the channel; signing in opens the
 * new owner's.
 *
 * WITHOUT BroadcastChannel nothing is posted or heard, and the app behaves as before: other tabs
 * refresh when they come back after a minute away or reconnect.
 */
import { activeProfileId, householdProfileIds } from './apiProfileScope'
import { invalidateHeard, setWriteListener } from './dataVersions'

/** What one tab tells the others after a write. */
export interface TabWriteMessage {
  kind: 'tc-write'
  /** The owner whose data changed: `account-<id>` or `local`. */
  owner: string
  /** The profile the write landed on (X-Profile-Id): the first of `profileIds`. */
  profileId: number
  /**
   * Every profile the write landed on. A change to a row a household view shows from another
   * profile lands on that row's profile, not the active one, and an action of several requests can
   * land on more than one. A tab that reads any of them follows the write. Left out by a tab that
   * names only `profileId`.
   */
  profileIds?: number[]
  /** The entity names the write invalidates. */
  tags: string[]
}

/** The part of a BroadcastChannel this module uses, so a test can hand in its own. */
export interface TabChannel {
  postMessage: (message: TabWriteMessage) => void
  close: () => void
  onmessage: ((event: MessageEvent) => void) | null
}

/** Opens the channel with this name, or answers null when the browser has none. */
export type TabChannelFactory = (name: string) => TabChannel | null

const browserChannel: TabChannelFactory = (name) =>
  typeof BroadcastChannel === 'undefined'
    ? null
    : (new BroadcastChannel(name) as unknown as TabChannel)

export const TAB_CHANNEL_PREFIX = 'tc-writes:'

let channel: TabChannel | null = null
let owner: string | null = null

function isWriteMessage(data: unknown): data is TabWriteMessage {
  if (data === null || typeof data !== 'object') return false
  const message = data as Partial<TabWriteMessage>
  return (
    message.kind === 'tc-write' &&
    typeof message.owner === 'string' &&
    typeof message.profileId === 'number' &&
    (message.profileIds === undefined ||
      (Array.isArray(message.profileIds) &&
        message.profileIds.every((id) => typeof id === 'number'))) &&
    Array.isArray(message.tags) &&
    message.tags.every((tag) => typeof tag === 'string')
  )
}

/** What every tab of the owner follows, whichever profiles it reads: the profile list. */
const OWNER_WIDE_TAGS: ReadonlySet<string> = new Set(['profiles', 'households'])

/**
 * Another tab's write: bump what it changed, when it is this owner's and a profile read here, and
 * the profile list whatever profile it landed on.
 */
function receive(data: unknown): void {
  if (!owner || !isWriteMessage(data) || data.owner !== owner) return
  const landed = data.profileIds && data.profileIds.length > 0 ? data.profileIds : [data.profileId]
  const read = householdProfileIds()
  const tags = landed.some((id) => read.includes(id))
    ? data.tags
    : data.tags.filter((tag) => OWNER_WIDE_TAGS.has(tag))
  if (tags.length === 0) return
  // Held while this tab is away, and bumped with its return (dataVersions.ts invalidateHeard).
  invalidateHeard(tags)
}

/**
 * This tab's write: tell the others where it landed. That is the profile each request named, which
 * for a change to another profile's row is that profile; the active profile only when none named
 * one.
 */
function announce(tags: readonly string[], profileIds: readonly number[]): void {
  if (!channel || !owner) return
  const landed = profileIds.length > 0 ? [...profileIds] : [activeProfileId()]
  try {
    channel.postMessage({
      kind: 'tc-write',
      owner,
      profileId: landed[0]!,
      profileIds: landed,
      tags: [...tags],
    })
  } catch {
    // A closed channel or a message the browser cannot copy: the other tabs catch up on resume.
  }
}

/**
 * Follow and announce writes for `next` (from `onboardingOwnerFor`: `account-<id>`, `local`, or
 * null when nobody is signed in). Null closes the channel. Calling it again for the same owner
 * keeps the open channel.
 */
export function startTabSync(next: string | null, open: TabChannelFactory = browserChannel): void {
  if (next !== null && next === owner && channel) return
  stopTabSync()
  if (next === null) return
  let opened: TabChannel | null
  try {
    opened = open(`${TAB_CHANNEL_PREFIX}${next}`)
  } catch {
    opened = null
  }
  if (!opened) return
  channel = opened
  owner = next
  opened.onmessage = (event) => {
    receive(event.data)
  }
  setWriteListener(announce)
}

/** Stop following and announcing writes: on sign-out, and when the app closes. */
export function stopTabSync(): void {
  setWriteListener(null)
  if (channel) {
    channel.onmessage = null
    try {
      channel.close()
    } catch {
      // Already closed.
    }
  }
  channel = null
  owner = null
}

/** The owner this tab follows, or null. Test and diagnostic use. */
export function tabSyncOwner(): string | null {
  return owner
}
