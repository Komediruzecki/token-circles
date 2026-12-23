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
 * - **Deleted since, it goes.** When the first send landed and the transaction was deleted before
 *   the resend, often on another device, the Worker keeps the key's tombstone and refuses the
 *   resend (CLIENT_KEY_DELETED, migration 0064). The entry leaves the list with a notice
 *   (core/entrySender.ts): sending it again would bring back what the person deleted.
 * - **Refused, it stays.** Any other answer that refuses the entry (a category or account deleted
 *   since, the profile no longer shared, a field the rules refuse) keeps it here with the reason,
 *   for the person to fix on the Transactions form or to drop. Nothing else goes without them.
 * - **Per account, one item per entry.** Each entry is its own localStorage item,
 *   `tc-entry-queue:<owner>:<key>` (tabSync's owner for the account, `account-<id>`), so two tabs
 *   writing at once never overwrite each other's entries, a reload keeps them, and another account
 *   signing in here never sends them. An offline start opens the app before anyone can say whose
 *   it is: the account last signed in on this device stands in, as the app itself opens on trust
 *   (App.tsx).
 * - **What is here, and what is not.** Reading the entries, their counts and the first send are
 *   in the entry chunk, as the quick entries are. Every change to the list (keeping, refusing,
 *   dropping) and the sign-out question are core/entryQueueWrites.ts, a chunk of its own asked for
 *   on the first add that waits.
 * - **Only new entries.** Edits and deletes need the connection and say so. Local-first never
 *   waits: its own runtime always answers.
 */
import { createSignal, untrack } from 'solid-js'
import { api } from './api.js'
import { ApiError } from './apiError'
import { activeProfileId } from './apiProfileScope'
import { connection, whenReachable } from './connectivity'
import { newKey } from './newKey'
import { withAnswerTimeout } from './requestTimeout'
import type { TransactionCreateParams } from '../types/api'
import type { Transaction } from '../types/models'
import type { Connection } from './connectivity'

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
  /** The refusal is the profile's, not the entry's: it can no longer be written by this account. */
  readonly profileBlocked?: true
  /**
   * When a tab started its first send (`Date.now()`), until that send hands it over or ends. Other
   * tabs, and a start after the app was closed mid-send, leave it to that send for
   * FIRST_SEND_HOLD_MS (core/entrySender.ts).
   */
  readonly sendingSince?: number
  /**
   * A send of it has started (its first send, or a resend), so it may be in the account whatever
   * answer came back. Undo of such an entry cannot just take it out (`undone`).
   */
  readonly sent?: true
  /**
   * Undo was pressed for an entry that was sent. Kept, uncounted and unlisted, until the sender has
   * made sure no row of it is in the account: it sends it with its key (the Worker answers with the
   * row it saved, or makes it) and deletes that row, saying nothing (core/entrySender.ts).
   */
  readonly undone?: true
}

/** How long an entry marked `sendingSince` is left to the send that marked it. */
export const FIRST_SEND_HOLD_MS = 10_000

/** Each entry's item is this, its account, ':' and its key. */
export const STORE_PREFIX = 'tc-entry-queue:'
/** The account last signed in on this device, for an offline start. */
const OWNER_KEY = 'tc-entry-queue-owner'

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
    (entry.refused === undefined || typeof entry.refused === 'string') &&
    (entry.sendingSince === undefined || typeof entry.sendingSince === 'number') &&
    (entry.sent === undefined || entry.sent) &&
    (entry.undone === undefined || entry.undone)
  )
}

/** The item an entry of `account` is kept in. */
export function entryItem(account: string, key: string): string {
  return `${STORE_PREFIX}${account}:${key}`
}

/** The waiting entries of `account`, oldest first. Unreadable storage holds none. */
export function storedEntries(account: string): WaitingEntry[] {
  const prefix = `${STORE_PREFIX}${account}:`
  const found: WaitingEntry[] = []
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const item = localStorage.key(i)
      if (item === null || !item.startsWith(prefix)) continue
      const parsed: unknown = JSON.parse(localStorage.getItem(item) ?? 'null')
      if (isWaitingEntry(parsed)) found.push(parsed)
    }
  } catch {
    return found
  }
  return found.sort((a, b) => a.madeAt - b.madeAt)
}

/** Read the signed-in account's entries again: after a change here or in another tab. */
export function refreshWaitingEntries(): void {
  const account = untrack(owner)
  setEntries(account === null ? [] : storedEntries(account))
}

let listening = false

/**
 * Another tab changed the entries. They are read again here, and sent from here too: the tab
 * that made them may have closed before the connection came back.
 */
function listenToOtherTabs(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key.startsWith(LANDED_PREFIX)) {
      // Another tab sent entries this one may have said wait: it says they are in.
      const account = untrack(owner)
      if (account !== null && event.key === landedItem(account) && event.newValue !== null) {
        void entryQueueWrites().then(
          (writes) => {
            writes.heardLanded(event.newValue ?? '')
          },
          () => undefined
        )
      }
      return
    }
    if (event.key !== null && !event.key.startsWith(STORE_PREFIX)) return
    refreshWaitingEntries()
    if (senderWork() > 0) scheduleSend()
  })
}

/** The item a tab writes the keys it just sent to, for the account's other tabs to hear. */
const LANDED_PREFIX = 'tc-entry-queue-landed:'
export function landedItem(account: string): string {
  return `${LANDED_PREFIX}${account}`
}

/**
 * The keys of entries on their first send from this tab (core/entryQueueWrites.ts sendFromOutbox).
 * Kept on the device from the moment Add is pressed, they count as waiting only once that send
 * got no answer, or was refused: an add answered in a moment never shows as waiting.
 */
const [firstSends, setFirstSends] = createSignal<ReadonlySet<string>>(new Set())

/** Mark `key` as on its first send from this tab, or no longer. */
export function markFirstSend(key: string, sending: boolean): void {
  setFirstSends((held) => {
    const next = new Set(held)
    if (sending) next.add(key)
    else next.delete(key)
    return next
  })
}

/** Whether the entry `key` is on its first send from this tab. Not reactive. */
export function inFirstSend(key: string): boolean {
  return untrack(firstSends).has(key)
}

/** The signed-in account's waiting entries, oldest first. Reactive. */
export const waitingEntries = (): readonly WaitingEntry[] =>
  entries().filter((e) => !firstSends().has(e.key) && e.undone === undefined)

/**
 * An entry this tab sent from the waiting list and Token Circles saved, with the id of the row it
 * saved (null when the answer named none), and when (`Date.now()`).
 */
export interface LandedEntry {
  readonly entry: WaitingEntry
  readonly id: number | null
  readonly at: number
}

/** How long a landed entry is remembered at most, read or not. */
export const LANDED_HOLD_MS = 30_000

/**
 * The entries sent from the waiting list a moment ago. The Transactions list shows a waiting entry
 * until its row is read (features/transactionsRedesign/QueuedRows.tsx): the entry leaves the list
 * the moment its send is answered, and the list's read of the row comes after, so without these it
 * would be in neither for that while. Here, in the entry chunk, so the page reads them without the
 * sender's chunk (core/entrySender.ts), which notes them.
 */
const [landed, setLanded] = createSignal<readonly LandedEntry[]>([])

/** The entries sent from the waiting list in the last LANDED_HOLD_MS, oldest first. Reactive. */
export const landedEntries = landed

/** `entry` was sent and saved as row `id`: noted before it leaves the waiting list. */
export function noteLanded(entry: WaitingEntry, id: number | null): void {
  const now = Date.now()
  setLanded((held) => [
    ...held.filter((one) => one.entry.key !== entry.key && now - one.at < LANDED_HOLD_MS),
    { entry, id, at: now },
  ])
}

/** The landed entry `key` is shown in its own row now, or never will be: forget it. */
export function forgetLanded(key: string): void {
  setLanded((held) =>
    held.some((one) => one.entry.key === key) ? held.filter((one) => one.entry.key !== key) : held
  )
}

/** How many entries wait, refused ones included. Reactive. */
export const waitingCount = (): number => waitingEntries().length

/** How many of them the Worker refused, waiting for a fix. Reactive. */
export const refusedCount = (): number =>
  waitingEntries().filter((e) => e.refused !== undefined).length

/**
 * How many entries are kept on this device for the account: waiting, refused, and on their first
 * send. What a sign-out asks about (App's signOutAsked). Not reactive.
 */
export function keptEntryCount(): number {
  const account = untrack(owner)
  return account === null ? 0 : storedEntries(account).filter((e) => e.undone === undefined).length
}

/** How many entries the sender has work for: unsent, refused excluded, and undone ones. */
export function senderWork(): number {
  const account = untrack(owner)
  if (account === null) return 0
  return storedEntries(account).filter(
    (e) => e.undone === true || (e.refused === undefined && !untrack(firstSends).has(e.key))
  ).length
}

/** How many still wait to go (not refused). Not reactive. */
export function unsentCount(): number {
  return untrack(waitingEntries).filter((e) => e.refused === undefined).length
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
  // Another account than the last one here: the quick lists kept for the others go
  // (entryQueueWrites.dropQuickLists). Their waiting entries stay, for their next sign-in.
  if (account !== null && lastEntryQueueOwner() !== account) dropQuickLists(account)
  setOwner(account)
  if (account !== null) {
    try {
      localStorage.setItem(OWNER_KEY, account)
    } catch {
      /* storage refused: an offline start then has no stand-in, and its adds fail as before */
    }
  }
  refreshWaitingEntries()
  if (account !== null && senderWork() > 0) scheduleSend()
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
 * The chunk that changes what waits, and keeps the quick lists (core/entryQueueWrites.ts). One
 * place asks for it, so the entry chunk carries its file name once.
 */
export const entryQueueWrites = () => import('./entryQueueWrites')

/** Take out every quick list kept on this device but `account`'s (core/entryQueueWrites.ts). */
function dropQuickLists(account: string | null): void {
  void entryQueueWrites().then(
    (writes) => {
      writes.dropQuickLists(account)
    },
    () => undefined
  )
}

/**
 * Signed out on purpose: no account stands in at an offline start any more, and every quick list
 * kept on this device goes. The entries stay, under their account, for its next sign-in here.
 */
export function forgetEntryQueueOwner(): void {
  try {
    localStorage.removeItem(OWNER_KEY)
  } catch {
    /* nothing to forget */
  }
  dropQuickLists(null)
  setOwner(null)
  refreshWaitingEntries()
}

/**
 * A key nobody else's entry has. The full Transactions form sends one with every create too, so a
 * second Save after an answer that never came lands once (shared/clientKey.ts).
 */
export const newEntryKey = newKey

/**
 * An answer that never came (status 0), or Token Circles saying it can't take it right now (502,
 * 503, 504): the entry can wait and go again, its key keeping it from landing twice. On the inline
 * path (local-first, refused storage) a plain 500 does not wait; it may be a fault that would only
 * repeat. The outbox's first send waits on a 500 too, as the sender does
 * (core/entryQueueWrites.ts firstSend).
 */
export type WaitCause = 'connection' | 'no-answer' | 'server'

/**
 * Why an add that failed can wait ('connection' when the browser says offline, 'no-answer' for a
 * send that got none while it says online: a timeout, or a connection dropped on the way), or null.
 */
export function waitsFor(error: unknown): WaitCause | null {
  if (!(error instanceof ApiError)) return null
  if (error.status === 0) return untrack(connection) === 'offline' ? 'connection' : 'no-answer'
  return error.status === 502 || error.status === 503 || error.status === 504 ? 'server' : null
}

export type QuickEntryResult =
  { readonly kind: 'saved'; readonly transaction: Transaction } | { readonly kind: 'waiting' }

/**
 * Whether a quick entry's add goes out now ('send') or waits on the device at once ('wait').
 *
 * It waits at once only when the app already knows nothing answers: the browser says offline, or
 * a probe after a request with no answer found the origin out of reach (core/connectivity.ts). A
 * send then could only fail, or, on iOS, where `navigator.onLine` can stay true after the wifi
 * drops, hang until its time runs out with the quick entry held open. Nothing waits with nobody
 * to keep it for (local-first, signed out): local-first's own runtime always answers.
 */
export function quickAddPlan(state: Connection, account: string | null): 'send' | 'wait' {
  return account !== null && state !== 'online' ? 'wait' : 'send'
}

/** Keep the entry to go later, saying why it waits. False when it cannot be kept. */
async function keepToSend(
  entry: Omit<WaitingEntry, 'refused'>,
  cause: WaitCause
): Promise<boolean> {
  if (untrack(owner) === null) return false
  const writes = await entryQueueWrites().catch(() => null)
  // Kept after a send that went out: it may be in the account already (`sent`).
  return writes !== null && writes.queueEntry(entry, cause, true)
}

/**
 * Save a quick entry, with a key of its own.
 *
 * Signed in, it goes through the outbox (core/entryQueueWrites.ts sendFromOutbox): kept on the
 * device first, then sent, and 'waiting' comes back at once, so the quick entry closes the moment
 * Add is pressed, whatever the connection does. Its answer comes later: saved (`onSaved`, as a save
 * here would), waiting for the connection, or refused into Review with the Worker's words. A create
 * asks the person nothing on its way (no balance check applies to one), so nothing needs the quick
 * entry open for it.
 *
 * Local-first, or a device that will not keep it, it is sent here as before: 'saved', or, with no
 * answer within ANSWER_TIMEOUT_MS (15 s) or Token Circles not able to take it right now, kept to go
 * later ('waiting') if it can be. Any other answer is thrown.
 */
export async function saveQuickEntry(
  body: QuickEntryBody,
  onSaved?: (transaction: Transaction) => void
): Promise<QuickEntryResult> {
  const key = newEntryKey()
  const entry = { key, body, profileId: activeProfileId(), madeAt: Date.now() }
  if (untrack(owner) !== null) {
    const writes = await entryQueueWrites().catch(() => null)
    if (writes?.sendFromOutbox(entry, untrack(connection), onSaved)) return { kind: 'waiting' }
  }
  try {
    // Lie-fi answers nothing and fails nothing: after a while that counts as no answer too. Not
    // QUICK_ADD_TIMEOUT_MS: with nobody to keep it for (local-first), a slow add said to have
    // failed while it still lands would be added again, with a new key, and be in twice.
    const transaction = await withAnswerTimeout(() =>
      api.createTransaction({ ...body, client_key: key })
    )
    return { kind: 'saved', transaction }
  } catch (error) {
    const cause = waitsFor(error)
    if (cause === null || !(await keepToSend(entry, cause))) throw error
    return { kind: 'waiting' }
  }
}

/**
 * A quick entry opened: bring in the chunk that keeps entries, while there may still be a
 * connection to fetch it with. Kept for the moment its add gets no answer, when, with no worker
 * cache (a first visit, the dev server), it could no longer be fetched.
 */
export function prepareEntryQueue(): void {
  if (untrack(owner) !== null) void entryQueueWrites().catch(() => undefined)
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
  setFirstSends(new Set<string>())
  setLanded([])
  setReviewOpen(false)
}
