/**
 * entryQueue — quick-entry adds that got no answer, waiting on this device until Token Circles
 * answers again, then sent in the order they were made.
 *
 * A quick entry (the command bar, the Guided Orbit) sends its add at once, with a key of its own
 * (`client_key`). With no answer (offline, or the connection dropped on the way) the entry waits
 * here instead of failing, and the quick entry closes as it does after a save. Once the origin
 * answers again (core/connectivity.ts `whenReachable`), each waiting entry goes to the profile it
 * was made in, oldest first (core/entrySender.ts).
 *
 * - **Once, however often it goes.** An answer can be lost after the Worker saved the entry. The
 *   resend carries the same key, and the Worker keeps one entry per key and profile (migration
 *   0059, worker/src/routes/transactions.ts): it answers with the entry it saved the first time.
 *   The local-first runtime keeps keys the same way (storage/idb.ts, `by_client_key`).
 * - **Refused, it stays.** An answer that refuses the entry (a category or account deleted since,
 *   the profile no longer shared, a field the rules refuse) keeps it here with the reason, for the
 *   person to fix on the Transactions form or to drop. Nothing goes without them.
 * - **Per account.** Kept in localStorage under `tc-entry-queue:<owner>`, tabSync's owner for the
 *   account (`account-<id>`), so a reload keeps them and another account signing in here never
 *   sends them; each entry names its profile. An offline start opens the app before anyone can
 *   say whose it is: the account last signed in on this device stands in, as the app itself opens
 *   on trust (App.tsx).
 * - **Only new entries.** Edits and deletes need the connection and say so. Local-first never
 *   waits: its own runtime always answers.
 */
import { createSignal, untrack } from 'solid-js'
import { api, toast } from './api.js'
import { ApiError } from './apiError'
import { activeProfileId } from './apiProfileScope'
import { showChoice } from './confirmStore'
import { whenReachable } from './connectivity'
import type { TransactionCreateParams } from '../types/api'
import type { Transaction } from '../types/models'

/** What a quick entry gives api.createTransaction, before its key is added. */
export type QuickEntryBody = Omit<TransactionCreateParams, 'client_key'>

export interface WaitingEntry {
  /** The key the entry was first sent with: its id here, and its `client_key` at the Worker. */
  readonly key: string
  readonly body: QuickEntryBody
  /** The profile it was made in. It goes there, whichever profile is on screen by then. */
  readonly profileId: number
  /** When it was made (`Date.now()`), which orders the sending. */
  readonly madeAt: number
  /** Why the Worker refused it, in the Worker's words. Absent while it waits to go. */
  readonly refused?: string
}

const STORE_PREFIX = 'tc-entry-queue:'
/** The account last signed in on this device, for an offline start. */
const OWNER_KEY = 'tc-entry-queue-owner'

/** What the quick entry says when its add waits here. */
export const WAITING_TOAST =
  "No connection, so this entry waits on this device. It's added to your account once you're back online."

const [owner, setOwner] = createSignal<string | null>(null)
const [entries, setEntries] = createSignal<readonly WaitingEntry[]>([])
const [reviewOpen, setReviewOpen] = createSignal(false)

function isAccountOwner(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.startsWith('account-')
}

function isWaitingEntry(value: unknown): value is WaitingEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<WaitingEntry>
  return (
    typeof entry.key === 'string' &&
    typeof entry.body === 'object' &&
    entry.body !== null &&
    typeof entry.profileId === 'number' &&
    typeof entry.madeAt === 'number' &&
    (entry.refused === undefined || typeof entry.refused === 'string')
  )
}

/** The waiting entries of `account`, oldest first. Unreadable storage holds none. */
export function storedEntries(account: string): WaitingEntry[] {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + account)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter(isWaitingEntry).sort((a, b) => a.madeAt - b.madeAt)
      : []
  } catch {
    return []
  }
}

/** Store `list` as `account`'s waiting entries. False when storage refused it. */
function store(account: string, list: readonly WaitingEntry[]): boolean {
  try {
    if (list.length === 0) localStorage.removeItem(STORE_PREFIX + account)
    else localStorage.setItem(STORE_PREFIX + account, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

/** Read the signed-in account's entries again: after a change here or in another tab. */
function refresh(): void {
  const account = untrack(owner)
  setEntries(account === null ? [] : storedEntries(account))
}

let listening = false

function listenToOtherTabs(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key.startsWith(STORE_PREFIX)) refresh()
  })
}

/** The signed-in account's waiting entries, oldest first. Reactive. */
export const waitingEntries = (): readonly WaitingEntry[] => entries()

/** How many entries wait, refused ones included. Reactive. */
export const waitingCount = (): number => entries().length

/** How many of them the Worker refused, waiting for a fix. Reactive. */
export const refusedCount = (): number => entries().filter((e) => e.refused !== undefined).length

/** How many still wait to go (not refused). Not reactive. */
export function unsentCount(): number {
  return untrack(entries).filter((e) => e.refused === undefined).length
}

/** The account whose entries these are, or null. Not reactive. */
export function entryQueueOwner(): string | null {
  return untrack(owner)
}

/** Whether the list of waiting entries is open (App draws it). Reactive. */
export const waitingEntriesOpen = reviewOpen

export function openWaitingEntries(): void {
  setReviewOpen(true)
}

export function closeWaitingEntries(): void {
  setReviewOpen(false)
}

/**
 * App: the account signed in on this tab, as tabSync names it (`account-<id>`), or null when nobody
 * is. Its entries are read, and sent once Token Circles answers.
 */
export function setEntryQueueOwner(next: string | null): void {
  const account = isAccountOwner(next) ? next : null
  listenToOtherTabs()
  setOwner(account)
  if (account !== null) {
    try {
      localStorage.setItem(OWNER_KEY, account)
    } catch {
      /* storage refused: an offline start then has no stand-in, and its adds fail as before */
    }
  }
  refresh()
  if (account !== null && unsentCount() > 0) scheduleSend()
}

/** The account last signed in on this device: whose entries an offline start makes. */
export function lastEntryQueueOwner(): string | null {
  try {
    const stored = localStorage.getItem(OWNER_KEY)
    return isAccountOwner(stored) ? stored : null
  } catch {
    return null
  }
}

/**
 * Signed out on purpose: no account stands in at an offline start any more. The entries stay,
 * under their account, for its next sign-in here.
 */
export function forgetEntryQueueOwner(): void {
  try {
    localStorage.removeItem(OWNER_KEY)
  } catch {
    /* nothing to forget */
  }
  setOwner(null)
  refresh()
}

/** Change one entry of `account`, or take it out (`next` null). */
export function changeEntry(
  account: string,
  key: string,
  next: (entry: WaitingEntry) => WaitingEntry | null
): void {
  const list = storedEntries(account).flatMap((entry) => {
    if (entry.key !== key) return [entry]
    const changed = next(entry)
    return changed === null ? [] : [changed]
  })
  store(account, list)
  if (untrack(owner) === account) refresh()
}

/** Take an entry out: dropped by the person, or saved through the Transactions form. */
export function forgetWaitingEntry(key: string): void {
  const account = untrack(owner)
  if (account !== null) changeEntry(account, key, () => null)
}

/** Take every entry of the signed-in account out (sign-out, "Drop them"). */
export function dropAllWaitingEntries(): void {
  const account = untrack(owner)
  if (account === null) return
  store(account, [])
  refresh()
}

/**
 * Before a sign-out from the app's buttons: with entries waiting, ask. True to sign out, with the
 * entries kept for this account's next sign-in here or dropped; false to stay signed in.
 */
export async function confirmSignOutWithEntriesWaiting(): Promise<boolean> {
  const count = untrack(entries).length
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

/** A key nobody else's entry has: a random UUID. */
export function newEntryKey(): string {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID()
  // Before iOS 15.4 there is no randomUUID: the same shape, version 4, from random bytes.
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Keep an entry to send later. False when it cannot be kept: nobody signed in, or no storage. */
export function queueEntry(entry: Omit<WaitingEntry, 'refused'>): boolean {
  const account = untrack(owner)
  if (account === null) return false
  const list = storedEntries(account)
  if (!list.some((held) => held.key === entry.key)) {
    if (!store(account, [...list, entry])) return false
  }
  refresh()
  scheduleSend()
  return true
}

export type QuickEntryResult =
  { readonly kind: 'saved'; readonly transaction: Transaction } | { readonly kind: 'waiting' }

/**
 * Save a quick entry: sent at once, with a key of its own. With no answer it waits here and goes
 * once Token Circles answers ('waiting'); an answer, a refusal or a failure, is thrown as before.
 */
export async function saveQuickEntry(body: QuickEntryBody): Promise<QuickEntryResult> {
  const key = newEntryKey()
  const profileId = activeProfileId()
  try {
    const transaction = await api.createTransaction({ ...body, client_key: key })
    return { kind: 'saved', transaction }
  } catch (error) {
    const noAnswer = error instanceof ApiError && error.status === 0
    if (!noAnswer || !queueEntry({ key, body, profileId, madeAt: Date.now() })) throw error
    toast(WAITING_TOAST, 'info')
    return { kind: 'waiting' }
  }
}

let sendScheduled = false

/**
 * Send what waits once Token Circles answers (core/entrySender.ts). The sender is a chunk of its
 * own, asked for only then: offline, with no worker cache to bring it (a first visit, the dev
 * server), asking for it would fail, and nothing would ask again once back.
 */
export function scheduleSend(): void {
  if (sendScheduled) return
  sendScheduled = true
  void whenReachable()
    .then(() => import('./entrySender'))
    .then(
      ({ sendWhenAnswered }) => {
        sendWhenAnswered()
      },
      () => undefined
    )
    .finally(() => {
      sendScheduled = false
    })
}

/** Tests only: forget the account and every signal. Storage is the test's own. */
export function __resetEntryQueueForTest(): void {
  sendScheduled = false
  setOwner(null)
  setEntries([])
  setReviewOpen(false)
}
