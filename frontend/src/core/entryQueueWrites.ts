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
import { api, toast } from './api.js'
import { ApiError, plainMessage } from './apiError'
import { showChoice } from './confirmStore'
import { noteNoAnswer } from './connectivity'
import {
  entryItem,
  entryQueueOwner,
  markFirstSend,
  openWaitingEntries,
  quickAddPlan,
  refreshWaitingEntries,
  scheduleSend,
  storedEntries,
  waitingEntries,
  waitsFor,
} from './entryQueue'
import { holdListReads } from './quickEntryLists'
import { QUICK_ADD_TIMEOUT_MS } from './requestTimeout'
import { removeToastsByChannel } from './toastStore'
import type { Transaction } from '../types/models'
import type { Connection } from './connectivity'
import type { WaitCause, WaitingEntry } from './entryQueue'
import type { QuickListName } from './quickEntryLists'

/** What the quick entry says when its add waits here because the device is offline. */
export const WAITING_TOAST =
  "No connection, so this entry waits on this device. It's added to your account once you're back online."

/**
 * What it says when the add got no answer while the device says it is online: a send that hung
 * (lie-fi, a slow connection, an iPhone just after its wifi dropped) or one dropped on the way.
 * "No connection" would not be true on a connection that is only slow.
 */
export const NO_ANSWER_WAITING_TOAST =
  "Token Circles hasn't answered yet, so this entry waits on this device. It's added to your account once it does."

/** What it says when Token Circles answered that it can't take it right now (502, 503, 504). */
export const SERVER_WAITING_TOAST =
  "Token Circles isn't answering right now, so this entry waits on this device. It's added to your account once it does."

const WAITING_WORDS: Readonly<Record<WaitCause, string>> = {
  connection: WAITING_TOAST,
  'no-answer': NO_ANSWER_WAITING_TOAST,
  server: SERVER_WAITING_TOAST,
}

/** The reason kept for a refusal that gave none. */
export const REFUSED_FALLBACK = "Token Circles didn't take this entry."

/** What the toast says once waiting entries are in. */
export function sentWords(count: number): string {
  return count === 1
    ? 'The entry that was waiting is in your account now.'
    : `The ${count} entries that were waiting are in your account now.`
}

/** What the toast says when the Worker refused waiting entries. */
export function refusedWords(count: number): string {
  return count === 1
    ? "An entry that was waiting wasn't saved. Review it to fix it or drop it."
    : `${count} entries that were waiting weren't saved. Review them to fix them or drop them.`
}

/** What the toast says when an add from the outbox was refused on its first send. */
export const REFUSED_FIRST_SEND = "That entry wasn't saved. Review it to fix it or drop it."

/**
 * An answer that refuses the entry itself, which a resend would only get again. No answer, the
 * Worker failing, a rate limit and an unconfirmed address are about the moment or the account.
 */
export function refusesEntry(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  const { status } = error
  if (status < 400 || status === 401 || status === 408 || status === 429 || status >= 500) {
    return false
  }
  return error.code !== 'EMAIL_UNCONFIRMED'
}

/** A refusal about the profile the entry goes to rather than the entry: a 403 that names no code. */
export function blocksProfile(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code === undefined
}

/**
 * The toast channel of "this entry waits" and "the entries that were waiting are in": one replaces
 * the other. An iPhone whose wifi came back just as an add gave up showed both at once (6.0.0).
 */
export const ENTRY_QUEUE_TOAST_CHANNEL = 'entry-queue'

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
  if (cause !== undefined) sayWaits(cause)
  return true
}

/** "This entry waits", on the channel the notice that it is in replaces. */
function sayWaits(cause: WaitCause): void {
  toast(WAITING_WORDS[cause], 'info', { channel: ENTRY_QUEUE_TOAST_CHANNEL })
}

/**
 * The outbox (entryQueue.saveQuickEntry): keep the entry on this device, then send it, so the quick
 * entry can close the moment Add is pressed. False, with nothing kept, when it cannot be kept
 * (nobody signed in, or storage refused); the caller then sends it as before.
 *
 * - Known to be offline, or the origin out of reach (`state`): it waits at once and is not sent.
 * - Answered in time: it leaves the device and `onSaved` hears of it, as after a save.
 * - No answer within QUICK_ADD_TIMEOUT_MS: it waits, and says so, and the sender takes it on. The
 *   send carries on: if it lands, the notice that it is in takes the place of the one that it
 *   waits, and a resend meanwhile gets the row it saved (its key).
 * - No answer at all, 502 to 504, 401, 408, 429, an unconfirmed address: it waits for the sender.
 * - Refused (a 400 about a field, a 403 about the profile, a 500): it stays with the Worker's words,
 *   for Review, where it is fixed on the Transactions form or dropped.
 *
 * A reload while the first send is on its way keeps the entry: the next start sends it.
 */
export function sendFromOutbox(
  entry: Omit<WaitingEntry, 'refused'>,
  state: Connection,
  onSaved?: (transaction: Transaction) => void
): boolean {
  const account = entryQueueOwner()
  if (account === null) return false
  if (quickAddPlan(state, account) === 'wait') {
    return queueEntry(entry, state === 'offline' ? 'connection' : 'no-answer')
  }
  markFirstSend(entry.key, true)
  if (!put(account, entry)) {
    markFirstSend(entry.key, false)
    return false
  }
  refreshWaitingEntries()
  void firstSend(account, entry, onSaved)
  return true
}

async function firstSend(
  account: string,
  entry: Omit<WaitingEntry, 'refused'>,
  onSaved?: (transaction: Transaction) => void
): Promise<void> {
  let handedOver = false
  // What the send changes is read once it is answered, as after a save (quickEntrySave).
  const release = holdListReads()
  /** The entry waits from now on: counted, and the sender's to send. */
  const handOver = (cause: WaitCause | null) => {
    if (handedOver) return
    handedOver = true
    release()
    markFirstSend(entry.key, false)
    refreshWaitingEntries()
    scheduleSend()
    if (cause !== null) sayWaits(cause)
  }
  const timer = setTimeout(() => {
    noteNoAnswer()
    handOver('no-answer')
  }, QUICK_ADD_TIMEOUT_MS)
  try {
    const transaction = await api.createTransaction({ ...entry.body, client_key: entry.key })
    clearTimeout(timer)
    const stillHere = storedEntries(account).some((held) => held.key === entry.key)
    changeEntry(account, entry.key, () => null)
    markFirstSend(entry.key, false)
    if (!handedOver) {
      onSaved?.(transaction)
      release()
    } else if (stillHere) {
      removeToastsByChannel(ENTRY_QUEUE_TOAST_CHANNEL)
      toast(sentWords(1), 'success', { channel: ENTRY_QUEUE_TOAST_CHANNEL })
    }
  } catch (error) {
    clearTimeout(timer)
    const cause = waitsFor(error)
    if (cause !== null) {
      handOver(cause)
      return
    }
    if (!refusesEntry(error) && error instanceof ApiError && error.status < 500) {
      // About the account or the moment (401, 408, 429, an unconfirmed address): the sender waits
      // for it, and the app asks for whatever it needs.
      handOver(null)
      return
    }
    if (handedOver) return // The sender has it, and says what became of it.
    release()
    const blocked = blocksProfile(error)
    changeEntry(account, entry.key, (held) => ({
      ...held,
      refused: plainMessage(error, REFUSED_FALLBACK),
      ...(blocked ? { profileBlocked: true as const } : {}),
    }))
    markFirstSend(entry.key, false)
    refreshWaitingEntries()
    removeToastsByChannel(ENTRY_QUEUE_TOAST_CHANNEL)
    toast(REFUSED_FIRST_SEND, 'warning', {
      durationMs: 15_000,
      action: { label: 'Review', onClick: openWaitingEntries },
    })
  }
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
