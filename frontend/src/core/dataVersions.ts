/**
 * dataVersions — one version counter per entity, bumped automatically by every successful
 * mutation, in both storage modes.
 *
 * WHY THIS EXISTS. Since keep-alive page mounting (#317) every visited page stays mounted and
 * keeps the copy of the data it fetched on first mount. Nothing told a mounted page that another
 * page had changed that data, so the app grew one counter per reported bug: `profileVersion` for
 * profile switches, then `tagsVersion` after a tag created on the Tags page left the bulk-tag
 * modal on Transactions saying "No tags yet". Every entity that never got a bug report never got
 * a counter — which is why a category created on the Categories page still does not reach the
 * Transactions page's add-transaction form without a browser reload.
 *
 * The pattern was right; doing it by hand, once per incident, was the problem. This generalises
 * it: a counter per entity, created on demand, and bumped from ONE place — `apiFetch`, the single
 * function every API call in the app passes through (typed client, raw helpers, cloud and local
 * alike). A new POST route therefore invalidates its readers without the person who wrote it
 * knowing this file exists, and it behaves identically in serverless mode because the local
 * router sits behind the same choke point.
 *
 * Consumers read `entityVersion('categories')` inside the reactive tracking function they already
 * pass to `refetchOnActive` / `gatedSource` (core/pageVisibility.ts), so a hidden page still
 * defers its refetch until it is shown. This file adds the missing edge to the reactive graph; it
 * does not change when anyone acts on it.
 *
 * NOT a cache. Reads still go to the network/IndexedDB every time, exactly as before, with one
 * exception that attaches at the same seam: `sharedRead`, for an endpoint that two readers on one
 * page both ask for. It keeps an answer only until the next write to what it reads.
 */
import { batch, createSignal, untrack } from 'solid-js'
import { isUserStatePath } from '../../../shared/accountStateKeys'
import { getProfiles } from './appStore'
import { isReadSentAsPost } from './readsSentAsPost'
import type { Accessor, Setter } from 'solid-js'

/**
 * Entity names are the first path segment of the API route that owns them, so the mapping from a
 * mutated URL to the entity it invalidates needs no table.
 *
 * This union is the canonical list, for reference and for a call site that wants the name checked
 * (`const tag: EntityTag = 'categories'`). The functions below take a plain `string` on purpose:
 * `tagsForPath` derives names from whatever URL it is handed, so a route added next week
 * invalidates its readers without anyone editing this file.
 */
export type EntityTag =
  | 'accounts'
  | 'analytics'
  | 'bills'
  | 'budgets'
  | 'categories'
  | 'counterparties'
  | 'dashboard'
  | 'housing'
  | 'import'
  | 'loans'
  | 'people'
  | 'portfolio'
  | 'profiles'
  | 'receipts'
  | 'recurring'
  | 'reports'
  | 'retirement'
  | 'retirement-goals'
  | 'savings-goals'
  | 'settings'
  | 'tags'
  | 'transactions'
  | 'transfer-reviews'

const slots = new Map<string, [Accessor<number>, Setter<number>]>()

function slot(tag: string): [Accessor<number>, Setter<number>] {
  let existing = slots.get(tag)
  if (!existing) {
    // Module-level signal, deliberately outside any root: these outlive every component, the same
    // way appStore's store does. They are never disposed, and there is one per entity, so there is
    // nothing to leak.
    existing = createSignal(0) as [Accessor<number>, Setter<number>]
    slots.set(tag, existing)
  }
  return existing
}

/**
 * Reactive read. Call inside a tracking scope — typically the `track` argument of
 * `refetchOnActive`, or the source of a `gatedSource` — to refetch when this entity changes.
 */
export function entityVersion(tag: string): number {
  return slot(tag)[0]()
}

/**
 * Bump one entity's counter. Called by `apiFetch`. Call it directly only from a test, or when a
 * refused write shows the page's copy is out of date: a 404 on a delete another tab already made
 * bumps nothing, though the row on screen is gone.
 */
export function invalidateEntity(tag: string): void {
  slot(tag)[1]((n) => n + 1)
}

/**
 * Writes that change more than the entity in their own URL.
 *
 * A transaction write moves every derived view: the dashboard's totals, the analytics charts, the
 * spent-per-budget figures, the reports. Those are separate endpoints, so nothing in the path
 * would otherwise tell their readers to refetch — this is the table that says so. Keep it small
 * and keep it honest: an entry here costs a refetch on every write to the source entity.
 *
 * Entries are followed transitively, so list only the direct effect. A write that creates
 * transactions says `transactions` and inherits everything a transaction write moves; copying the
 * transaction entry by hand is how marking a bill paid came to skip the budgets and the reports.
 */
const ALSO_INVALIDATES: Record<string, readonly string[]> = {
  transactions: [
    'dashboard',
    'analytics',
    'budgets',
    'reports',
    'accounts',
    'transfer-reviews',
    'people',
  ],
  // Recurring rows materialise into transactions.
  recurring: ['transactions'],
  // Marking a bill paid writes a transaction, and the dashboard lists the upcoming bills.
  bills: ['transactions', 'dashboard'],
  // Renaming or deleting a category re-labels transactions and re-buckets every derived view.
  categories: ['dashboard', 'analytics', 'budgets', 'reports', 'people'],
  // What a loan owes counts in net worth, on the Dashboard, on Accounts and as Retirement's start;
  // and a loan's answer switches its property with it.
  loans: ['accounts', 'dashboard'],
  // Budget allocation changes what the dashboard's budget card reports.
  budgets: ['dashboard'],
  // People changes (renaming, merging, linking a household profile) move transactions and net worth.
  people: ['transactions', 'dashboard'],
  // Cross-profile transfers create loan legs and change household balances in Who owes whom.
  transfers: ['transactions', 'people'],
  // Imports create transactions in bulk, and may create accounts, categories, and people on the way. The
  // routes are `/api/import/*`, singular: keyed `imports`, this entry matched no URL at all.
  import: ['transactions', 'accounts', 'categories', 'transfer-reviews', 'people'],
}

/**
 * Writes that move another entity where the rest of their own entity's writes do not, so the
 * per-entity table above cannot carry them. Undoing an import — the DELETE on its log — deletes
 * the transactions it created and recomputes the balances; recording a log, the POST every import
 * ends with, touches only the log.
 */
const WRITES_THAT_ALSO_MOVE: readonly { path: RegExp; moves: string }[] = [
  { path: /^\/api\/import-logs\/[^/?]+/, moves: 'transactions' },
  // Import anyway imports rows that waited at a balance check, as an import does; Skip makes them
  // deleted rows, which the Import page lists (L4a).
  { path: /^\/api\/transfer-reviews\/checked-period\/import/, moves: 'import' },
  { path: /^\/api\/transfer-reviews\/checked-period\/skip/, moves: 'transaction-sources' },
  // Linking, keeping apart, dismissing, or scanning transfer reviews changes transactions and balances.
  {
    path: /^\/api\/transfer-reviews\/(?:\d+\/decide|decide-all|scan)(?:[/?]|$)/,
    moves: 'transactions',
  },
  // Unlinking a linked transfer can restore or recreate the held sub-account category.
  { path: /^\/api\/transactions\/[^/?]+\/unlink/, moves: 'categories' },
  { path: /^\/api\/transactions\/[^/?]+\/separate/, moves: 'categories' },
  // What an import's review taught moves rows from the catch-all, and its Undo moves them back.
  { path: /^\/api\/remembered\/teach(?:[/?]|$)/, moves: 'transactions' },
]

/**
 * Map an app-API path to the entity names a successful write to it invalidates.
 *
 * `/api/categories`, `/api/categories/5`, `/api/categories/5/merge` and `/api/categories?x=1` all
 * resolve to `categories`. Anything that is not an `/api/<name>` path resolves to nothing, so an
 * unexpected URL is inert rather than invalidating the world. The path's own entity comes first,
 * and each name appears once however many routes through the table reach it.
 *
 * The account's own state (`/api/account/state`: a wizard step, a finished tour, a hidden card)
 * moves no data, so it resolves to nothing too: a tour finished on one page reloads none.
 */
export function tagsForPath(path: string): string[] {
  if (isReadSentAsPost(path) || isUserStatePath(path)) return []
  const match = /^\/api\/([a-zA-Z][a-zA-Z0-9-]*)/.exec(path)
  if (!match) return []
  const tags: string[] = []
  const reach = (tag: string) => {
    if (tags.includes(tag)) return
    tags.push(tag)
    for (const next of ALSO_INVALIDATES[tag] ?? []) reach(next)
  }
  reach(match[1])
  for (const write of WRITES_THAT_ALSO_MOVE) if (write.path.test(path)) reach(write.moves)
  return tags
}

/**
 * Settings keys that only the store which writes them reads back, so saving one moves nothing a
 * reader of `settings` shows.
 *
 * `achievements` is the badge record: the unlocks and the dismissed advice cards. The badge store
 * (core/achievementsStore.ts) keeps it in memory and reads it from the settings only when it
 * evaluates, which a settings write never starts (core/dataChangedEvent.ts). Every evaluation that
 * earns a badge saves it, though, and as a plain settings write that told the circles on Dashboard
 * and Progress and About this space to read their settings again (and the circles their holdings),
 * for keys the save had not touched.
 *
 * Local-first names the profile in the key (`achievements:3`), so the suffix is ignored here.
 */
const SETTINGS_ONLY_THEIR_STORE_READS: ReadonlySet<string> = new Set(['achievements'])

/**
 * Whether a write to `/api/settings` saves the base currency (`currency`), which the profile list
 * carries for each profile (GET /api/profiles): its readers follow it, the tab that shows that
 * profile in another tab among them (core/shownCurrency.ts). Local-first keeps one for the browser.
 */
function savesBaseCurrency(path: string, body: unknown): boolean {
  if (!/^\/api\/settings(?:\?|$)/.test(path) || typeof body !== 'string') return false
  try {
    const written: unknown = JSON.parse(body)
    return (
      written !== null &&
      typeof written === 'object' &&
      !Array.isArray(written) &&
      Object.prototype.hasOwnProperty.call(written, 'currency')
    )
  } catch {
    return false
  }
}

/**
 * Whether a write can have given its profile a currency. An account saved in one nobody chose a
 * currency for names the first, and so does a statement (worker/src/base-currency.ts). The profile list
 * says who has none, and is read again for it.
 */
function givesACurrency(path: string, profileId: number | undefined): boolean {
  if (!/^\/api\/(?:accounts|import)(?:[/?]|$)/.test(path)) return false
  return untrack(() =>
    getProfiles().some((profile) => profile.id === profileId && profile.currency === null)
  )
}

/**
 * Whether a write to `/api/settings` saves only keys from the set above. A body this cannot read
 * as a JSON object with at least one key answers false, and the write bumps `settings` as before.
 */
function savesOnlySettingsNobodyFollows(path: string, body: unknown): boolean {
  if (!/^\/api\/settings(?:\?|$)/.test(path) || typeof body !== 'string') return false
  let written: unknown
  try {
    written = JSON.parse(body)
  } catch {
    return false
  }
  if (written === null || typeof written !== 'object' || Array.isArray(written)) return false
  const keys = Object.keys(written)
  return (
    keys.length > 0 &&
    keys.every((key) => SETTINGS_ONLY_THEIR_STORE_READS.has(key.replace(/:\d+$/, '')))
  )
}

/**
 * Told what every write this tab delivers changed, once per delivery, after its own counters are
 * bumped: the entity names, and the profiles the requests named (X-Profile-Id), which is where they
 * landed. A change to a row a household view shows from another profile lands on that profile, not
 * the active one (core/apiProfileScope.ts, rowProfileId), so the active profile cannot stand in for
 * it. Empty when no request named one. core/tabSync.ts sets it to pass them to the app's other
 * tabs. Null when nothing listens. Bumps that are not this tab's writes (a resume, a message from
 * another tab, a direct `invalidateEntity`) are not passed on, so two tabs never echo each other.
 */
export type WriteListener = (tags: readonly string[], profileIds: readonly number[]) => void
let writeListener: WriteListener | null = null

/** Set or clear the listener above. */
export function setWriteListener(listener: WriteListener | null): void {
  writeListener = listener
}

function deliver(tags: readonly string[], profileIds: readonly number[]): void {
  // One write is one reactive update, however many counters it bumps. A category write bumps
  // `categories` and `budgets` together; a page that tracks both would otherwise see two separate
  // changes and refetch everything twice for one save.
  batch(() => {
    for (const tag of tags) invalidateEntity(tag)
  })
  if (tags.length > 0) writeListener?.(tags, profileIds)
}

/**
 * A change made without a request through `apiFetch`, delivered as a write is: to this tab's
 * readers and, through the write listener, to the app's other tabs. A restore is one: every profile
 * comes back under a new id, which a tab that has one open must hear of (core/tabSync.ts). In the
 * browser it sends no request at all (idb.ts importData), and in the account the import's own tags
 * name what a statement changes, not the profiles.
 */
export function deliverWrite(tags: readonly string[]): void {
  deliver(tags, [])
}

/** How many `asOneWrite` actions are running, and what their requests bumped meanwhile. */
let actionsRunning = 0
const heldTags = new Set<string>()
/** The profiles the held requests named, delivered with their tags. */
const heldProfiles = new Set<number>()

/**
 * The single hook `apiFetch` calls after every request it completes.
 *
 * Only a successful non-GET invalidates: a GET changes nothing, and a rejected write (a 400 from
 * a validation guard, a 401 from an expired session) left the server's state alone, so refetching
 * would be pure waste. HEAD and OPTIONS are treated as reads for the same reason.
 *
 * `body` is the request's body as sent. It is read for one route only: a settings write that saves
 * nothing but keys their own store reads back bumps nothing (`SETTINGS_ONLY_THEIR_STORE_READS`).
 *
 * `profileId` is the profile the request named (X-Profile-Id), when it named one: where the write
 * landed, which the write listener passes on.
 */
export function invalidateForRequest(
  path: string,
  method: string | undefined,
  ok: boolean,
  body?: unknown,
  profileId?: number
): void {
  if (!ok) return
  const verb = (method ?? 'GET').toUpperCase()
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return
  if (savesOnlySettingsNobodyFollows(path, body)) return
  const tags = tagsForPath(path)
  if (tags.length > 0 && (savesBaseCurrency(path, body) || givesACurrency(path, profileId))) {
    tags.push('profiles')
  }
  const profiles = profileId === undefined ? [] : [profileId]
  // Part of a larger action: delivered with the rest of it, when it ends. See asOneWrite.
  if (actionsRunning > 0) {
    for (const tag of tags) heldTags.add(tag)
    for (const profile of profiles) heldProfiles.add(profile)
    return
  }
  deliver(tags, profiles)
}

/**
 * Deliver the requests one action makes as one write: every counter they bump is bumped once, in
 * one update, when the last of them has finished — not once per request.
 *
 * Some actions are several requests. Applying fifty auto-categorize picks is fifty PUTs, tagging
 * a selection with two tags is two POSTs, saving with a receipt is the save and then the upload.
 * Each request bumps its counters as it completes, so a page following them refetched after every
 * one: fifty full list reloads for one click of Apply.
 *
 * The hold is app-wide, because `apiFetch` cannot tell whose request it has just completed: a
 * write made elsewhere while an action runs is delivered when the action ends, and overlapping
 * actions are delivered together when the last one does. Nothing is dropped — a request that
 * succeeded before a later one failed is still delivered, and the failure is passed on.
 */
export async function asOneWrite<T>(work: () => Promise<T>): Promise<T> {
  actionsRunning += 1
  try {
    return await work()
  } finally {
    actionsRunning -= 1
    if (actionsRunning === 0 && heldTags.size > 0) {
      const tags = [...heldTags]
      const profiles = [...heldProfiles]
      heldTags.clear()
      heldProfiles.clear()
      deliver(tags, profiles)
    }
  }
}

/**
 * Bump every counter that something is actually tracking.
 *
 * Used by resume revalidation (core/dataRevalidation.ts) when the app comes back from the
 * background: at that point any entity could have been changed by another device, another tab or
 * the scheduled importer, and the client has no way to know which. Bumping all of them is correct
 * rather than wasteful — a slot exists only because a consumer called `entityVersion` for it, and
 * `pageVisibility` defers every hidden page, so this costs one refetch on the visible page and
 * nothing at all until the others are next shown.
 */
export function invalidateAllEntities(): void {
  // Everything covers what another tab wrote while this one was away: held, it would be read again.
  heardWhileAway.clear()
  refreshedAt = steadyNow()
  // One update for all of them: Budgets tracks both `categories` and `budgets`, and would
  // otherwise refetch once per counter on every resume.
  batch(() => {
    for (const [, setVersion] of slots.values()) setVersion((n) => n + 1)
  })
}

/**
 * Another tab's writes, heard while this page is hidden (core/dataRevalidation.ts). They are
 * bumped when it is shown again, in one update with whatever the return bumps itself. A page on
 * screen, focused or not (two windows side by side, focus in the captcha's frame), bumps them at
 * once. Release case s08 5.2 found Transactions reading four endpoints twice each on a return
 * after a minute, once for the other tab's write as it came and once for the revalidation; the
 * held writes, and a return right after following one (`releaseHeardWrites`), make it one.
 */
let away = false
const heardWhileAway = new Set<string>()

/**
 * When this tab last read what is on screen anew, on the steady clock below: another tab's write
 * followed as it came, or every counter revalidated (a reconnect, a return).
 */
let refreshedAt: number | null = null

/** A clock that only moves forward: how long ago a write was followed is not the wall clock's say. */
function monotonicNow(): number {
  return typeof window === 'undefined' ? Date.now() : window.performance.now()
}
let steadyNow: () => number = monotonicNow

/** Tests only: stand in for the steady clock (`null` puts the real one back). */
export function __setMonotonicClockForTest(clock: (() => number) | null): void {
  steadyNow = clock ?? monotonicNow
}

/** Another tab's write (core/tabSync.ts): bump what it changed now, or hold it while away. */
export function invalidateHeard(tags: readonly string[]): void {
  if (away) {
    for (const tag of tags) heardWhileAway.add(tag)
    return
  }
  refreshedAt = steadyNow()
  batch(() => {
    for (const tag of tags) invalidateEntity(tag)
  })
}

/** This tab went away: hold what other tabs write until it is back. */
export function holdHeardWrites(): void {
  away = true
}

/**
 * This tab is back. `everything`: the return revalidates every counter, which covers what was
 * held; otherwise only what was held is bumped. One update either way.
 *
 * A return within `justReadMs` of this tab reading what is on screen anew revalidates nothing
 * more: another tab's write followed as it came (a page on screen, unfocused), or a reconnect
 * that revalidated everything. A page follows more counters than a write moves (the Transactions
 * list follows categories, receipts and tags too), so any revalidation would read it again.
 * Measured on the steady clock: release case 5.2 moves only `Date.now` to stand for its minute
 * away, as the away window itself is measured.
 */
export function releaseHeardWrites(everything: boolean, justReadMs = 0): void {
  away = false
  const justRead = refreshedAt !== null && steadyNow() - refreshedAt < justReadMs
  if (everything && !justRead) {
    invalidateAllEntities()
    return
  }
  if (heardWhileAway.size === 0) return
  const tags = [...heardWhileAway]
  heardWhileAway.clear()
  batch(() => {
    for (const tag of tags) invalidateEntity(tag)
  })
}

/** The entity names currently being tracked. Test and diagnostic use. */
export function trackedEntities(): string[] {
  return [...slots.keys()]
}

/** Per endpoint, the last answer and the question it answered (scope and versions). */
const sharedReads = new Map<string, { asked: string; answer: Promise<unknown> }>()

/**
 * One read for every reader that asks the same question between the same two writes.
 *
 * Two readers that follow the same entity refetch on the same bump. When they ask the same
 * endpoint, the second gets the first one's answer instead of sending the request again: the
 * Dashboard's portfolio list and its circles both read `GET /api/portfolio/holdings`, and every
 * portfolio write, resume and next show asked it twice.
 *
 * `scope` says whose data is asked for (the profiles, the storage mode): an answer for another
 * scope is never handed out. `tags` are what the answer reads, and an answer is handed out only
 * while none of their counters has moved since it was asked, so the next write, resume or
 * reconnect asks again. A read that fails is forgotten at once, so the next reader asks again too.
 * One answer is kept per endpoint. Every reader gets the same object: treat it as read-only.
 *
 * Not tracked: the readers already track the counters that tell them when to read.
 */
export function sharedRead<T>(
  endpoint: string,
  scope: string,
  tags: readonly string[],
  read: () => Promise<T>
): Promise<T> {
  const versions = untrack(() => tags.map((tag) => `${tag}:${String(entityVersion(tag))}`))
  const asked = JSON.stringify([scope, versions])
  const held = sharedReads.get(endpoint)
  if (held?.asked === asked) return held.answer as Promise<T>
  const entry = { asked, answer: read() as Promise<unknown> }
  sharedReads.set(endpoint, entry)
  entry.answer.catch(() => {
    if (sharedReads.get(endpoint) === entry) sharedReads.delete(endpoint)
  })
  return entry.answer as Promise<T>
}

/**
 * Forget the answer `sharedRead` keeps for `endpoint`, so the next reader asks: for the start of a
 * session, when no earlier answer may stand in (an App mounted again, a sign-out).
 */
export function forgetSharedRead(endpoint: string): void {
  sharedReads.delete(endpoint)
}

/** Test-only: forget the answer `sharedRead` keeps for `endpoint`. */
export function __forgetSharedReadForTest(endpoint: string): void {
  forgetSharedRead(endpoint)
}

/** Test-only: forget every counter so one test's bumps cannot leak into the next. */
export function __resetDataVersionsForTest(): void {
  away = false
  heardWhileAway.clear()
  refreshedAt = null
  slots.clear()
  heldTags.clear()
  heldProfiles.clear()
  sharedReads.clear()
  writeListener = null
}
