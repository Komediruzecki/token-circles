/**
 * Shared helpers for local API handlers.
 */
import { daysInMonth } from '../../../../../shared/calendarMonths'
import { formatDate } from '../../../../../shared/dateFormat'
import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../../../../shared/householdAccess'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { refusalOf } from '../../../../../shared/refusal'
import { activeProfileId, profileOpenedHere } from '../../apiProfileScope'
import { normalizedTransactionAmount } from '../../transactionAmount'
import { getDB, IndexedDBAdapter, ProfileGoneError } from '../idb'
import type { NotFoundMessages } from '../../../../../shared/notFound.messages'
import type { FieldErrors } from '../../../../../shared/refusal'

// Singleton: do NOT create additional IndexedDBAdapter instances.
// Multiple instances cause in-memory state divergence (caches, locks).
export const adapter = new IndexedDBAdapter()

export const json = (data: unknown, status = 200, pretty = false): Response => {
  const body = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data)
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export const ok = (data: Record<string, unknown> = {}): Response => json({ ok: true, ...data })

/** The 404 for a row that isn't there, as the Worker words it. */
export const notFound = (what: keyof NotFoundMessages): Response =>
  json({ error: NOT_FOUND[what] }, 404)

/** The 400 for a body a check refused: `{ error, fields }`, as the Worker answers it. */
export const refuse = (fields: FieldErrors): Response => json(refusalOf(fields), 400)

/**
 * Runs `work` inside `tx` and waits for the transaction: all of it is written or none. A throw
 * partway aborts it, and its settled `done` leaves no rejection behind for the crash screen.
 */
export async function inTransaction<T>(
  tx: { abort(): void; done: Promise<void> },
  work: () => Promise<T>
): Promise<T> {
  try {
    const result = await work()
    await tx.done
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      // A failed request has already aborted it.
    }
    await tx.done.catch(() => undefined)
    throw error
  }
}

export function idParam(params: Record<string, string>, key = 'p1'): number {
  return parseInt(params[key], 10)
}

/** Return a row only when it belongs to the active write profile. */
export async function currentProfileRecord(
  storeName: string,
  id: number,
  profileId?: number
): Promise<Record<string, any> | null> {
  const db = await getDB()
  const row = (await (db as any).get(storeName, id)) as Record<string, any> | undefined
  if (!row) return null
  const ownerId = profileId ?? (await adapter.getCurrentProfileId())
  return row.profile_id === ownerId ? row : null
}

/** Validate a nullable foreign key against the active write profile. */
export async function currentProfileOwns(
  storeName: string,
  id: unknown,
  profileId?: number
): Promise<boolean> {
  if (id === null || id === undefined || id === '') return true
  const parsed = Number(id)
  if (!Number.isInteger(parsed) || parsed <= 0) return false
  return (await currentProfileRecord(storeName, parsed, profileId)) !== null
}

/**
 * Resolve the immutable write profile carried by one local API request. One that names a profile
 * this browser no longer has, from a tab that has a profile open, throws ProfileGoneError (403).
 */
export async function writeProfileIdFromHeaders(headers?: HeadersInit): Promise<number> {
  if (headers) {
    const normalized = new Headers(headers)
    const raw = normalized.get('x-profile-id')
    if (raw) {
      const id = Number(raw.split(',')[0]?.trim())
      if (Number.isInteger(id) && id > 0) {
        const db = await getDB()
        if (await db.get('profiles', id)) return id
        // A request built before this tab moved off a profile that went names that profile: refused,
        // as the Worker refuses it, never filed on the one the tab has open now. A tab with none
        // open yet keeps the fallback below.
        if (profileOpenedHere()) throw new ProfileGoneError()
      }
    }
  }
  return adapter.getCurrentProfileId()
}

/**
 * The profile a change to an existing row goes to: the one the request names (X-Profile-Id).
 *
 * A household view lists the rows of every selected profile, and the app names the profile that
 * owns the row it changes (core/apiProfileScope.ts, rowProfileHeaders), which need not be the
 * active one. Null when the request names a profile this browser does not have, deleted in another
 * tab while a page still showed its rows: the change is refused (HOUSEHOLD_ACCESS.profileGone)
 * (`profileGone`), as the Worker refuses it, and never goes to the active profile instead. A
 * request that names no profile at all changes the active profile's row, as it always did.
 *
 * Every profile in this browser is the person's own, so there is no View only or Totals only to
 * refuse here: those are shares between accounts, which only the Worker has.
 */
export async function rowWriteProfileId(headers?: HeadersInit): Promise<number | null> {
  const raw = headers ? new Headers(headers).get('x-profile-id') : null
  if (raw === null || raw.trim() === '') return adapter.getCurrentProfileId()
  const id = Number(raw.split(',')[0]?.trim())
  if (!Number.isInteger(id) || id <= 0) return null
  const db = await getDB()
  return (await db.get('profiles', id)) ? id : null
}

/**
 * The profile a new row goes to: the one the request names (X-Profile-Id), as the Worker files it.
 *
 * The app names the active profile on every request, and another one only for a row it adds on that
 * profile's behalf: the bill editor's "+ Add category", opened on another profile's bill, names the
 * bill's profile. Null when the request names another profile this browser no longer has: the create
 * is refused (`profileGone`), never filed on the active profile instead.
 *
 * A request that names the active profile, or none, keeps `getCurrentProfileId`, which also makes
 * the first profile of an empty browser: strict here, the first account of a new browser would be
 * refused. A tab whose open profile was deleted in another tab is refused there (idb.ts
 * ProfileGoneError), never moved to another profile.
 */
export async function createProfileId(headers?: HeadersInit): Promise<number | null> {
  const raw = headers ? new Headers(headers).get('x-profile-id') : null
  if (raw === null || raw.trim() === '') return adapter.getCurrentProfileId()
  const id = Number(raw.split(',')[0]?.trim())
  if (!Number.isInteger(id) || id <= 0) return null
  if (id === activeProfileId()) return adapter.getCurrentProfileId()
  const db = await getDB()
  return (await db.get('profiles', id)) ? id : null
}

/** The 403 for a change that names a profile this browser no longer has (`rowWriteProfileId`). */
export const profileGone = (): Response =>
  json({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE }, 403)

/**
 * Resolve the requested target profile ids from a request's headers, per-request.
 *
 * Reads `X-Profile-Ids` (a JSON array — used for multi-profile household exports) first,
 * then falls back to `X-Profile-Id` (a single id, or a comma-separated list). Returns
 * `undefined` when no profile header is present so callers can fall back to the active
 * profile.
 *
 * This is the ONLY per-request source of a request's target profile in the local router:
 * there is no shared mutable profile state on the adapter, so concurrent requests can
 * never clobber one another's target (which previously let a targeted delete land on the
 * wrong profile).
 */
export function targetProfileIdsFromHeaders(headers?: HeadersInit): number[] | undefined {
  const read = (name: string): string | null => {
    if (!headers) return null
    if (headers instanceof Headers) return headers.get(name)
    if (Array.isArray(headers)) {
      const pair = headers.find(([k]) => k.toLowerCase() === name)
      return pair ? pair[1] : null
    }
    const rec = headers as Record<string, string>
    const key = Object.keys(rec).find((k) => k.toLowerCase() === name)
    return key ? rec[key] : null
  }
  const toIds = (raw: string): number[] =>
    raw
      .split(',')
      .map((x) => parseInt(x, 10))
      .filter((x) => !isNaN(x))

  const idsHeader = read('x-profile-ids')
  if (idsHeader) {
    try {
      const parsed = JSON.parse(idsHeader) as unknown
      if (Array.isArray(parsed)) {
        const ids = parsed.map((x) => parseInt(String(x), 10)).filter((x) => !isNaN(x))
        if (ids.length > 0) return ids
      }
    } catch {
      const ids = toIds(idsHeader)
      if (ids.length > 0) return ids
    }
  }
  const idHeader = read('x-profile-id')
  if (idHeader) {
    const ids = toIds(idHeader)
    if (ids.length > 0) return ids
  }
  return undefined
}

// ── Date / amount helpers ─────────────────────────────────────────────────────

export function getAmount(t: Record<string, unknown>): number {
  return normalizedTransactionAmount(t)
}

export function monthStart(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}-01`
}

export function monthEnd(y: number, m: number): string {
  const lastDay = new Date(y, m, 0).getDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

export function nextMonth(y: number, m: number): { year: number; month: number } {
  if (m === 12) return { year: y + 1, month: 1 }
  return { year: y, month: m + 1 }
}

export function prevMonth(y: number, m: number): { year: number; month: number } {
  if (m === 1) return { year: y - 1, month: 12 }
  return { year: y, month: m - 1 }
}

/**
 * The same day one month after `startDate` (YYYY-MM-DD), or that month's last day when it is
 * shorter: 2026-03-01 gives 2026-04-01, 2026-01-31 gives 2026-02-28. The exclusive end of a
 * budget's month.
 *
 * Calendar arithmetic on the date's own numbers. Parsing it as UTC midnight, moving it with the
 * local-time setters and printing it as UTC again lost a day wherever the local offset differed
 * between the two ends, and west of UTC, where UTC midnight is the evening before, always.
 */
export function endOfNextMonth(startDate: string): string {
  const [y, m, d] = startDate.slice(0, 10).split('-').map(Number) as [number, number, number]
  const next = nextMonth(y, m)
  const day = Math.min(d, daysInMonth(next.year, next.month))
  return `${next.year}-${String(next.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** A `YYYY-MM` as "Mar 2026", the same in every timezone. */
export function monthLabel(month: string): string {
  return formatDate(month, 'month')
}

// ── Shared data helpers ───────────────────────────────────────────────────────

/** Fetch all records from a store across current profile IDs */
export async function getAllForProfiles(storeName: string): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  const all: Record<string, unknown>[] = []
  for (const pid of pids) {
    const rows = await db.getAllFromIndex(storeName, 'by_profile', pid)
    all.push(...rows)
  }
  return all
}

/** Build a category ID → category lookup map for the current profile */
export async function buildCategoryMap(): Promise<Map<number, Record<string, unknown>>> {
  const db = await getDB()
  const pid = await adapter.getCurrentProfileId()
  const cats = await db.getAllFromIndex('categories', 'by_profile', pid)
  return new Map((cats as Record<string, unknown>[]).map((c) => [c.id as number, c]))
}

/** Best-effort MIME type from a filename extension */
export function getMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase()
  const mimeMap: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    pdf: 'application/pdf',
    webp: 'image/webp',
    svg: 'image/svg+xml',
  }
  return ext && mimeMap[ext] ? mimeMap[ext] : 'application/octet-stream'
}
