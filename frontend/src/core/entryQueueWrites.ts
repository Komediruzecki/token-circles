/**
 * entryQueueWrites — every change to the quick entries waiting on this device (core/entryQueue.ts):
 * keeping one, refusing one, taking one out, and the question before a sign-out with some waiting.
 * Also the copy of the quick entries' lists an offline start offers (core/quickEntryLists.ts).
 *
 * A chunk of its own, as none of it runs before an add waits: the first add that gets no answer
 * asks for it (entryQueue.saveQuickEntry), and the worker's install brings it in for an offline
 * start (src/shellChunks.ts). Each entry is its own localStorage item, so a change here touches
 * that one entry and nothing another tab wrote.
 */
import { untrack } from 'solid-js'
import { toast } from './api.js'
import { showChoice } from './confirmStore'
import {
  entryItem,
  entryQueueOwner,
  refreshWaitingEntries,
  scheduleSend,
  storedEntries,
  waitingEntries,
} from './entryQueue'
import type { WaitCause, WaitingEntry } from './entryQueue'
import type { QuickListName } from './quickEntryLists'

/** What the quick entry says when its add waits here for the connection. */
export const WAITING_TOAST =
  "No connection, so this entry waits on this device. It's added to your account once you're back online."

/** What it says when Token Circles answered that it can't take it right now (502, 503, 504). */
export const SERVER_WAITING_TOAST =
  "Token Circles isn't answering right now, so this entry waits on this device. It's added to your account once it does."

/** Store one entry of `account`. False when storage refused it. */
function put(account: string, entry: WaitingEntry): boolean {
  try {
    localStorage.setItem(entryItem(account, entry.key), JSON.stringify(entry))
    return true
  } catch {
    return false
  }
}

/**
 * Keep an entry to send later, and say why it waits (`cause`). False when it cannot be kept:
 * nobody signed in, or no storage.
 */
export function queueEntry(entry: Omit<WaitingEntry, 'refused'>, cause?: WaitCause): boolean {
  const account = entryQueueOwner()
  if (account === null) return false
  if (!storedEntries(account).some((held) => held.key === entry.key) && !put(account, entry)) {
    return false
  }
  refreshWaitingEntries()
  scheduleSend()
  if (cause !== undefined) {
    toast(cause === 'connection' ? WAITING_TOAST : SERVER_WAITING_TOAST, 'info')
  }
  return true
}

/**
 * Change one entry of `account`, or take it out (`next` null). False when storage refused the
 * change, which leaves the entry as it was.
 */
export function changeEntry(
  account: string,
  key: string,
  next: (entry: WaitingEntry) => WaitingEntry | null
): boolean {
  const held = storedEntries(account).find((entry) => entry.key === key)
  if (held === undefined) return true
  const changed = next(held)
  let stored = true
  if (changed === null) {
    try {
      localStorage.removeItem(entryItem(account, key))
    } catch {
      stored = false
    }
  } else {
    stored = put(account, changed)
  }
  if (entryQueueOwner() === account) refreshWaitingEntries()
  return stored
}

/** Take an entry out: dropped by the person, or saved through the Transactions form. */
export function forgetWaitingEntry(key: string): void {
  const account = entryQueueOwner()
  if (account !== null) changeEntry(account, key, () => null)
}

/** Take every entry of the signed-in account out ("Drop them and sign out"). */
export function dropAllWaitingEntries(): void {
  const account = entryQueueOwner()
  if (account === null) return
  for (const entry of storedEntries(account)) changeEntry(account, entry.key, () => null)
}

/**
 * Before a sign-out from the app's buttons: with entries waiting, ask. True to sign out, with the
 * entries kept for this account's next sign-in here or dropped; false to stay signed in.
 */
export async function confirmSignOutWithEntriesWaiting(): Promise<boolean> {
  const count = untrack(waitingEntries).length
  if (count === 0) return true
  const choice = await showChoice(
    [
      count === 1
        ? "1 entry hasn't reached your account yet."
        : `${count} entries haven't reached your account yet.`,
      'Signed out, they stay on this device and go the next time you sign in here.',
    ],
    {
      title: 'Sign out with entries waiting?',
      confirmText: 'Sign out',
      alternativeText: count === 1 ? 'Drop it and sign out' : 'Drop them and sign out',
      cancelText: 'Stay signed in',
    }
  )
  if (choice === 'cancel') return false
  if (choice === 'alternative') dropAllWaitingEntries()
  return true
}

/**
 * What a quick entry reads of each row, and so all a kept list holds: what it offers and files an
 * entry under. Never a balance or an amount. A category's kind and parent are what the command bar
 * matches "coffee" or "groceries" by (core/entry/parseEntry.ts).
 */
const KEPT_FIELDS: Readonly<Record<QuickListName, readonly string[]>> = {
  categories: ['id', 'profile_id', 'name', 'type', 'color', 'icon', 'kind', 'parent_id'],
  accounts: ['id', 'profile_id', 'name', 'type', 'currency'],
}

/**
 * The quick entries' lists kept for an offline start, `<owner>:<profile>:<list>` after this. They
 * are a copy of names, not unsaved data, so on a shared device they go sooner than the waiting
 * entries do: all of them on a sign-out on purpose, and every other account's when an account
 * signs in here (dropQuickLists).
 */
const QUICK_LISTS_PREFIX = 'tc-quick-lists:'

function quickListItem(account: string, profileId: number, list: QuickListName): string {
  return `${QUICK_LISTS_PREFIX}${account}:${profileId}:${list}`
}

/**
 * Keep the last good read of a quick entry's list for `account` and `profileId`, for an offline
 * start. Only the fields a quick entry reads (KEPT_FIELDS); storage that refuses keeps nothing.
 */
export function keepQuickList(
  account: string,
  profileId: number,
  list: QuickListName,
  rows: readonly object[]
): void {
  const fields = KEPT_FIELDS[list]
  const kept = rows.map((row) =>
    Object.fromEntries(
      fields
        .filter((field) => field in row)
        .map((field) => [field, (row as Record<string, unknown>)[field]])
    )
  )
  try {
    localStorage.setItem(quickListItem(account, profileId, list), JSON.stringify(kept))
  } catch {
    /* storage refused: an offline start then says the list did not load, as before */
  }
}

/** The list kept for `account` and `profileId`, or null when there is none it can read. */
export function keptQuickList(
  account: string,
  profileId: number,
  list: QuickListName
): Array<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(quickListItem(account, profileId, list)) ?? 'null'
    )
    if (!Array.isArray(parsed)) return null
    return parsed.filter(
      (row): row is Record<string, unknown> =>
        typeof row === 'object' &&
        row !== null &&
        typeof (row as { id?: unknown }).id === 'number' &&
        (row as { profile_id?: unknown }).profile_id === profileId &&
        typeof (row as { name?: unknown }).name === 'string'
    )
  } catch {
    return null
  }
}

/**
 * Take out every kept quick list but `account`'s: all of them for null (a sign-out on purpose),
 * every other account's when `account` signs in here. A session that ended keeps its account's
 * lists only until someone else signs in on this device.
 */
export function dropQuickLists(account: string | null): void {
  const mine = account === null ? null : `${QUICK_LISTS_PREFIX}${account}:`
  try {
    const gone: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const item = localStorage.key(i)
      if (item?.startsWith(QUICK_LISTS_PREFIX) && (mine === null || !item.startsWith(mine))) {
        gone.push(item)
      }
    }
    for (const item of gone) localStorage.removeItem(item)
  } catch {
    /* storage refused: nothing to take out */
  }
}
