/**
 * entrySender — sends the entries that wait on this device (core/entryQueue.ts) once Token Circles
 * answers: oldest first, each to the profile it was made in, with the key it was first sent with.
 *
 * - **Saved**: the entry leaves the list. A resend of one the Worker saved already is answered
 *   with that row (its key), so it lands once.
 * - **Refused** (a 4xx about the entry): it stays, with the Worker's reason, for a fix or a drop,
 *   and the next one goes.
 * - **Deleted since** (410, CLIENT_KEY_DELETED): its first send landed, its answer was lost, and
 *   the transaction was deleted, often on another device, before this send. The Worker stored
 *   nothing (migration 0064), and the entry leaves the list with a notice: sending it again would
 *   bring back what the person deleted.
 * - **No answer, the Worker failing (5xx), too many requests**: the pass stops, and the next
 *   try waits for the connection and for a little longer each time (2 s, doubling to a minute).
 * - **Signed out (401)**, or the session now another account's (another sign-in in this browser):
 *   it stops until this account signs in (entryQueue.setEntryQueueOwner). Each pass first asks
 *   `/auth/me` whose session the cookie is.
 * - **The profile out of reach** (a 403: deleted, no longer shared, View only, Totals only): it
 *   stays, marked as the profile's refusal rather than the entry's, for a fix elsewhere or a drop.
 *   The Worker looks the key up with read access first, so one it saved already is answered.
 *
 * One pass at a time in a tab, and one across the tabs of an account (Web Locks, where the browser
 * has them; where it does not, the keys still keep a second send from landing twice).
 *
 * A chunk of its own: it runs only once an add got no answer, never before the first screen
 * (scripts/check-entry-size.mjs), and the worker's install brings it in (src/shellChunks.ts).
 */
import { CLIENT_KEY_DELETED, CLIENT_KEY_DELETED_STATUS } from '../../../shared/clientKeyDeleted'
import { api, apiDelete, apiPost, toast } from './api.js'
import { ApiError, plainMessage } from './apiError'
import { whenReachable } from './connectivity'
import {
  entryQueueOwner,
  FIRST_SEND_HOLD_MS,
  inFirstSend,
  noteLanded,
  openWaitingEntries,
  senderWork,
  storedEntries,
} from './entryQueue'
import {
  blocksProfile,
  changeEntry,
  ENTRY_QUEUE_TOAST_CHANNEL,
  isUndone,
  REFUSED_FALLBACK,
  refusedWords,
  refusesEntry,
  sentWords,
  tellLanded,
} from './entryQueueWrites'
import { withAnswerTimeout } from './requestTimeout'
import { removeToastsByChannel } from './toastStore'
import type { WaitingEntry } from './entryQueue'

// Kept here too: what the sender says and decides, now shared with the outbox's first send.
export { blocksProfile, REFUSED_FALLBACK, refusedWords, refusesEntry, sentWords }

/** What the notice says once waiting entries turn out deleted since they were saved. */
export function deletedWords(count: number): string {
  return count === 1
    ? "An entry that was waiting had already been saved, then deleted, maybe on another device. It won't be added again."
    : `${count} entries that were waiting had already been saved, then deleted, maybe on another device. They won't be added again.`
}

/** How a pass ended: everything that could go went, or it waits for the connection or a sign-in. */
export type PassOutcome = 'done' | 'wait' | 'signed-out'

/** The Worker's answer to a key whose row was deleted since it was saved (shared/clientKey.ts). */
export function deletedSince(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === CLIENT_KEY_DELETED_STATUS &&
    error.code === CLIENT_KEY_DELETED
  )
}

async function sendOne(
  account: string,
  entry: WaitingEntry
): Promise<'saved' | 'refused' | 'deleted' | 'undone' | PassOutcome> {
  // From now on it may be in the account, whatever answer comes (Undo needs to know).
  if (
    entry.sent !== true &&
    !changeEntry(account, entry.key, (held) => ({ ...held, sent: true }))
  ) {
    return 'wait'
  }
  let row: unknown
  try {
    // ANSWER_TIMEOUT_MS, then the pass waits to go again (core/requestTimeout.ts).
    row = await withAnswerTimeout(() =>
      apiPost(
        '/api/transactions',
        { ...entry.body, client_key: entry.key },
        { profileId: entry.profileId }
      )
    )
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return 'signed-out'
    // Deleted since it was saved: it leaves, as a save does. Kept, it would wait for nothing.
    if (deletedSince(error)) return changeEntry(account, entry.key, () => null) ? 'deleted' : 'wait'
    if (!refusesEntry(error)) return 'wait'
    // Refused, so not in the account: an undone one is done with.
    if (isUndone(account, entry.key)) {
      return changeEntry(account, entry.key, () => null) ? 'undone' : 'wait'
    }
    const reason = plainMessage(error, REFUSED_FALLBACK)
    const blocked = blocksProfile(error)
    const kept = changeEntry(account, entry.key, (held) => ({
      ...held,
      refused: reason,
      ...(blocked ? { profileBlocked: true as const } : {}),
    }))
    // A refusal that could not be written down would be sent again at once: wait instead.
    return kept ? 'refused' : 'wait'
  }
  // Undo was pressed, before this send or while it was on its way: the row it answered with goes.
  if (entry.undone === true || isUndone(account, entry.key))
    return removeUndone(account, entry, row)
  // Noted before it leaves: the Transactions list shows it until the list has read its row.
  const id = (row as { id?: unknown } | null)?.id
  noteLanded(entry, typeof id === 'number' ? id : null)
  return changeEntry(account, entry.key, () => null) ? 'saved' : 'wait'
}

/**
 * An entry Undo was pressed for, answered with its row (the one its first send saved, or one made
 * now): that row is deleted, then the entry leaves. Nothing is said: the person read "Entry
 * removed." already. No answer to the delete keeps it for the next pass.
 */
async function removeUndone(
  account: string,
  entry: WaitingEntry,
  row: unknown
): Promise<'undone' | PassOutcome> {
  const id = (row as { id?: unknown } | null)?.id
  if (typeof id === 'number') {
    try {
      // In the entry's own profile, whichever is on screen; no balance question, as Undo on
      // "Entry added" asks none (entryQueueWrites.removeSavedEntry).
      await withAnswerTimeout(() =>
        apiDelete(`/api/transactions/${id}?confirmCheckChange=true`, {
          profileId: entry.profileId,
        })
      )
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return 'signed-out'
      // Gone already (404): done. Anything else: the next pass tries again.
      if (!(error instanceof ApiError && error.status === 404)) return 'wait'
    }
  }
  return changeEntry(account, entry.key, () => null) ? 'undone' : 'wait'
}

/** Whether the session this browser holds is still `account`'s: 'wait' when nothing answers. */
async function stillSignedIn(account: string): Promise<true | PassOutcome> {
  const session = await api.sessionCheck()
  if (session.kind === 'unanswered') return 'wait'
  if (session.kind !== 'signed-in' || `account-${session.account.id}` !== account) {
    return 'signed-out'
  }
  return true
}

async function pass(): Promise<PassOutcome> {
  const account = entryQueueOwner()
  if (account === null) return 'done'
  // Sent with this browser's cookie: it must still be this account's session, not one another
  // sign-in in this browser has put in its place.
  const session = await stillSignedIn(account)
  if (session !== true) return session
  let saved = 0
  let refused = 0
  let deleted = 0
  let outcome: PassOutcome = 'done'
  // Each entry once a pass, read afresh before each: another tab may have sent some, or the
  // person dropped one.
  const tried = new Set<string>()
  const landed: string[] = []
  for (;;) {
    if (entryQueueOwner() !== account) break
    const stored = storedEntries(account)
    // An entry on its first send is that send's until it hands it over: this tab's, or another
    // tab's (or one cut off by the app closing) for FIRST_SEND_HOLD_MS. Those are tried later.
    const held = stored.filter(
      (entry) =>
        !inFirstSend(entry.key) &&
        entry.sendingSince !== undefined &&
        Date.now() - entry.sendingSince < FIRST_SEND_HOLD_MS
    )
    if (held.length > 0) outcome = 'wait'
    const next = stored.find(
      (entry) =>
        (entry.refused === undefined || entry.undone === true) &&
        !tried.has(entry.key) &&
        !inFirstSend(entry.key) &&
        !held.includes(entry)
    )
    if (next === undefined) break
    tried.add(next.key)
    const sent = await sendOne(account, next)
    if (sent === 'saved') {
      saved += 1
      landed.push(next.key)
    } else if (sent === 'refused') refused += 1
    else if (sent === 'deleted') deleted += 1
    else if (sent === 'undone') continue
    else {
      outcome = sent
      break
    }
  }
  tellLanded(account, landed)
  // What this pass says takes the place of "this entry waits", never stacked under it.
  if (saved + deleted + refused > 0) removeToastsByChannel(ENTRY_QUEUE_TOAST_CHANNEL)
  if (saved > 0) toast(sentWords(saved), 'success', { channel: ENTRY_QUEUE_TOAST_CHANNEL })
  if (deleted > 0) toast(deletedWords(deleted), 'info', { durationMs: 12_000 })
  if (refused > 0) {
    toast(refusedWords(refused), 'warning', {
      durationMs: 15_000,
      action: { label: 'Review', onClick: openWaitingEntries },
    })
  }
  return outcome
}

/** Run `work` alone across this account's tabs, where the browser can say so. */
async function alone(work: () => Promise<PassOutcome>): Promise<PassOutcome> {
  const account = entryQueueOwner()
  const locks = typeof window === 'undefined' ? undefined : window.navigator.locks
  if (account === null || typeof locks?.request !== 'function') return work()
  return locks.request(`tc-entry-queue:${account}`, work)
}

let running: Promise<PassOutcome> | null = null

/** One pass over what waits now. Callers meanwhile share it. */
export function sendWaitingEntries(): Promise<PassOutcome> {
  running ??= alone(pass).finally(() => {
    running = null
  })
  return running
}

let scheduled = false

/** Send what waits, now if Token Circles answers, otherwise once it does. Asking again is free. */
export function sendWhenAnswered(): void {
  if (scheduled) return
  scheduled = true
  void (async () => {
    try {
      for (let wait = 2_000; entryQueueOwner() !== null && senderWork() > 0;) {
        await whenReachable()
        if ((await sendWaitingEntries()) !== 'wait') break
        await new Promise((done) => setTimeout(done, wait))
        wait = Math.min(wait * 2, 60_000)
      }
    } finally {
      scheduled = false
    }
  })()
}

/** Tests only: a pass or a wait left from one test does not reach the next. */
export function __resetEntrySenderForTest(): void {
  running = null
  scheduled = false
}
