/**
 * entryQueueWrites — every change to the quick entries waiting on this device (core/entryQueue.ts):
 * keeping one, refusing one, taking one out, and the question before a sign-out with some waiting.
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
