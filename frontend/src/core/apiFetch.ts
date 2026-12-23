/**
 * API Fetch Interceptor
 * Routes API calls to either the real backend (self-hosted) or IndexedDB (serverless)
 */
import { CLIENT_KEY_REUSED } from '../../../shared/clientKey'
import { PROFILE_GONE_REFUSAL } from '../../../shared/householdAccess'
import { language } from '../../../shared/i18n/languages'
import { ONCE_HEADER, REPLAYED_HEADER } from '../../../shared/once'
import { REAUTH_REQUIRED } from '../../../shared/reauth'
import { networkError, RequestTimeoutError, WriteUnconfirmedError } from './apiError'
import { noteAnswer, noteNoAnswer } from './connectivity'
import { announceDataChanged } from './dataChangedEvent'
import { invalidateEntity, invalidateForRequest } from './dataVersions'
import { withinTime } from './loadFailure'
import { COUNTED_ONCE, onceKeyFor } from './onceKeys'
import { pageIsLeaving } from './pageLeaving'
import { isReadSentAsPost } from './readsSentAsPost'
import { askWhoItIs, cancelledByPerson } from './reauth'
import { ranOutOfTime } from './requestTimeout'
import { getStorageMode } from './storage/storageFactory'
import { addToast } from './toastStore'
import {
  __setStillSavingMsForTest,
  stillSavingMs,
  trackWaiting,
  trackWrite,
} from './writesInFlight'

// One source for it: the button reads it from writesInFlight too.
export { STILL_SAVING_MS } from './writesInFlight'
import type { ApiError } from './apiError'
import type { StorageMode } from './storage/storageFactory'

// We lazy-import to avoid circular deps and to only load IndexedDB when needed
let _localApiRouter: ((url: string, init?: RequestInit) => Promise<Response>) | null = null

async function getLocalRouter(): Promise<(url: string, init?: RequestInit) => Promise<Response>> {
  if (!_localApiRouter) {
    const mod = await import('./storage/localApiRouter')
    _localApiRouter = mod.routeApiRequest
  }
  return _localApiRouter
}

// Deployed builds set VITE_API_URL (e.g. https://api.dev.<domain>); ApiClient then builds
// ABSOLUTE request URLs. Interception must recognize those too — matching only relative
// `/api/*` made serverless/demo mode silently bypass IndexedDB on deployed builds and hit
// the real API with no session (401s, and the local DB never initialized).
// Exported: the API access panel has to tell the user which URL to point an MCP client at,
// and that is this origin, not the SPA's own.
export const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

/**
 * Return the app-API path (`/api/...`, incl. query) when `url` targets our API — either a
 * relative `/api/*` path or an absolute `${VITE_API_URL}/api/*` URL. Null for anything else
 * (CDN, external services), which must always pass through to the network.
 */
function toApiPath(url: string): string | null {
  if (url.startsWith('/api')) return url
  if (API_ORIGIN && url.startsWith(`${API_ORIGIN}/api`)) return url.slice(API_ORIGIN.length)
  return null
}

/**
 * How long Token Circles waits for an answer, by kind of request (`requestKind`). Nothing that
 * changes data is ever cut off: a client that hangs up may cancel the Worker's work, and a handler
 * that does its work in steps (files in R2 first, then one D1 batch) would stop halfway.
 *
 * - A read gets READ_DEADLINE_MS (20 s) to its first byte, the status line: the Worker answers a
 *   read from D1 in well under a second, and 20 s is a slow phone connection and a cold start
 *   several times over, the wait a Dashboard card already had (WIDGET_TIMEOUT_MS). Exports, PDF
 *   reports and receipt files, which the Worker builds before it answers, get 2 minutes. After the
 *   first byte, the body may take as long as it keeps coming: it fails only when nothing arrives
 *   for IDLE_DEADLINE_MS (30 s). A big backup arriving steadily is never cut. Cutting a read is safe.
 * - A write is never cut. Past STILL_SAVING_MS (30 s) the app says it is still saving
 *   (core/writesInFlight.ts). Past its cap, 2 minutes (10 for imports, restores, the erase routes,
 *   bulk changes and deletes of a profile, an account or every transaction), the caller stops
 *   waiting with WriteUnconfirmedError, which says it may still go through, and the data it
 *   touches is read again; the request carries on, and if it lands later that data is read again.
 *   An upload (a body that is not text: a file) has no cap, as fetch cannot say how much of it has
 *   gone, and a 5 MB photo on a weak uplink takes minutes. A write's status line ends its wait: a
 *   2xx is a save, announced at once, however slow its body is.
 */
export const READ_DEADLINE_MS = 20_000
export const LONG_READ_DEADLINE_MS = 120_000
export const IDLE_DEADLINE_MS = 30_000
export const WRITE_CAP_MS = 120_000
export const LONG_WRITE_CAP_MS = 600_000

export type RequestKind = 'read' | 'long-read' | 'write' | 'long-write' | 'upload'

/** Reads the Worker builds in full before it answers: the backup and CSV exports, PDFs, a receipt. */
const LONG_READ = /^\/api\/(?:export|reports\/[^?]*pdf|receipts\/\d+\/file)/

/** Lookups sent as POST that read every row, or another server, before they answer. */
const LONG_POST_READ =
  /^\/api\/(?:import\/(?:execute|googlesheet)|transfer-reviews\/scan)(?:[/?]|$)/

/**
 * Writes that move a file or many rows: `/api/import` and its steps (not `/api/import-rules` and
 * the other lists named import-something), the erase routes, and changes to many transactions.
 */
const LONG_WRITE: readonly RegExp[] = [
  /^\/api\/import(?:[/?]|$)/,
  /^\/api\/(?:clear-all|profile\/data|profiles\/reseed-demo|transfer-reviews\/scan|v1\/import)/,
  /^\/api\/transactions\/(?:bulk|reconcile)/,
]

/** Deletes that do work outside one D1 batch first (R2 files, the Stripe customer). */
const LONG_DELETE = /^\/api\/(?:profiles\/\d+|account|transactions)(?:\?|$)/

const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** What kind of request `init` makes of `apiPath`, for its deadline. */
export function requestKind(apiPath: string, init?: RequestInit): RequestKind {
  const method = (init?.method ?? 'GET').toUpperCase()
  if (READS.has(method)) return LONG_READ.test(apiPath) ? 'long-read' : 'read'
  const body = init?.body
  if (body !== undefined && body !== null && typeof body !== 'string') return 'upload'
  // A lookup sent as POST because it takes a body changes nothing (core/readsSentAsPost.ts): a read,
  // which may be ended. The import's dry run, the sheet fetch and the transfer scan's dry run go
  // through every row, or ask Google, before they answer: the long read's time.
  if (isReadSentAsPost(apiPath)) return LONG_POST_READ.test(apiPath) ? 'long-read' : 'read'
  if (
    LONG_WRITE.some((pattern) => pattern.test(apiPath)) ||
    (method === 'DELETE' && LONG_DELETE.test(apiPath))
  ) {
    return 'long-write'
  }
  return 'write'
}

let deadlineForTest: number | null = null

/** Tests only: one wait for every deadline, cap and idle gap, so a test runs in milliseconds. */
export function __setRequestDeadlinesForTest(ms: number | null): void {
  deadlineForTest = ms
  __setStillSavingMsForTest(ms)
}

/**
 * How long a request may wait: a read for its first byte, a write before its caller stops waiting.
 * Null for an upload, which waits as long as the browser does.
 */
export function deadlineFor(apiPath: string, init?: RequestInit): number | null {
  const kind = requestKind(apiPath, init)
  if (kind === 'upload') return null
  if (deadlineForTest !== null) return deadlineForTest
  return {
    read: READ_DEADLINE_MS,
    'long-read': LONG_READ_DEADLINE_MS,
    write: WRITE_CAP_MS,
    'long-write': LONG_WRITE_CAP_MS,
  }[kind]
}

const idleMs = () => deadlineForTest ?? IDLE_DEADLINE_MS

/** Statuses whose answer has no body: a Response cannot be built with one. */
const NO_BODY = [204, 205, 304]

/** An abort, for a browser that gave none (Safari before 15.4 drops an abort's reason). */
const aborted = (reason: unknown): unknown =>
  reason ?? new DOMException('The operation was aborted.', 'AbortError')

/** A request the browser cancelled because the page is going: not a failure (pageLeaving.ts). */
function cancelledBy(error: unknown): ApiError {
  const cancelled = networkError(error)
  cancelled.cancelled = true
  cancelled.__handled = true
  return cancelled
}

/**
 * `body` as it arrives, failing with RequestTimeoutError when no chunk comes for the idle gap
 * while it is being read. Chunks pass through, so a large answer is held once, by its reader.
 */
function guardBody(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let timer: ReturnType<typeof setTimeout> | undefined
  let over = false
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const fail = (error: unknown) => {
        if (over) return
        over = true
        controller.error(error)
      }
      timer = setTimeout(() => {
        const stalled = new RequestTimeoutError()
        fail(stalled)
        reader.cancel(stalled).catch(() => undefined)
      }, idleMs())
      try {
        const { done, value } = await reader.read()
        clearTimeout(timer)
        if (over) return
        if (done) {
          over = true
          controller.close()
        } else {
          controller.enqueue(value)
        }
      } catch (error) {
        clearTimeout(timer)
        fail(
          pageIsLeaving()
            ? cancelledBy(error)
            : error instanceof TypeError
              ? networkError(error)
              : error
        )
      }
    },
    cancel: async (reason) => {
      clearTimeout(timer)
      over = true
      await reader.cancel(reason)
    },
  })
}

/** `answer` with its body guarded (guardBody), the status and headers as they came. */
function guarded(answer: Response): Response {
  const body = NO_BODY.includes(answer.status) || answer.body === null ? null : answer.body
  return new Response(body === null ? null : guardBody(body), {
    status: answer.status,
    statusText: answer.statusText,
    headers: answer.headers,
  })
}

/**
 * A read, ended at `ms` if its status line has not come: the request is aborted, and the wait
 * rejects at once even where the fetch ignores its signal. The caller's own signal stops it too,
 * with the caller's reason. `late` says whether the deadline ended it.
 */
async function readInTime(
  url: string,
  init: RequestInit,
  ms: number
): Promise<{ answer: Response } | { failure: unknown; late: boolean }> {
  const caller = init.signal ?? undefined
  const controller = new AbortController()
  let late = false
  const follow = () => {
    controller.abort(caller?.reason)
  }
  const timer = setTimeout(() => {
    late = true
    controller.abort(new DOMException('No answer in time.', 'TimeoutError'))
  }, ms)
  if (caller?.aborted) follow()
  else caller?.addEventListener('abort', follow)
  try {
    const answer = await new Promise<Response>((resolve, reject) => {
      const stop = () => {
        reject(aborted(controller.signal.reason) as Error)
      }
      if (controller.signal.aborted) stop()
      controller.signal.addEventListener('abort', stop)
      fetch(url, { ...init, signal: controller.signal }).then(resolve, reject)
    })
    return { answer: guarded(answer) }
  } catch (failure) {
    return { failure, late }
  } finally {
    clearTimeout(timer)
    caller?.removeEventListener('abort', follow)
  }
}

/** What became of a write: its answer, a failure, or no answer within its cap (it carries on). */
type WriteOutcome = { answer: Response } | { failure: unknown } | { unconfirmed: true }

/** What a write past its cap does when it ends after all. */
interface LateEnd {
  answered: (answer: Response) => void
  failed: () => void
}

/**
 * Edits to one row, one at a time (review of #894, round 3): a newer PUT, PATCH or DELETE of a path
 * waits until the older one settles, so an edit unconfirmed at its cap can never land after the edit
 * made after it and undo it. Nothing is aborted to make room: Cloudflare may cancel a Worker handler
 * whose client hangs up, and cutting a write could stop it halfway. A request the browser holds for
 * good (a connection that stays up and never answers: Chromium's fetch has no timeout of its own)
 * holds its row's next edit until the tab closes. An edit's cap starts when it is sent, not while it
 * waits (review of #895): a form's Save goes on to its other steps once its edit is answered, and
 * its button says "Waiting for your earlier change…" meanwhile (writesWaitingSince). Its caller's
 * signal still stops it while it waits. A create never waits: its client_key and the body it is
 * bound to make sends of one entry land once, with the newest values, in any order
 * (shared/bodyFingerprint.ts), and a resend held behind a send the browser never ends would never
 * land.
 */
const lanes = new Map<string, Promise<void>>()

/** An edit's lane, its row's path; none for a create (POST). */
function laneOf(apiPath: string, init: RequestInit): string | null {
  return (init.method ?? 'GET').toUpperCase() === 'POST' ? null : apiPath.split('?')[0]
}

/**
 * A write, never cut off. Past STILL_SAVING_MS it counts as still saving; past `cap` (none for an
 * upload) the caller stops waiting while the request carries on, and `late` hears how it ends. A
 * sign-in, sign-out, 2FA or passkey request is no change to data: it is not counted. Only the
 * caller's own signal can stop it.
 */
function writeInTime(
  url: string,
  init: RequestInit,
  apiPath: string,
  cap: number | null,
  late: LateEnd
): Promise<WriteOutcome> {
  const tracked = apiPath.startsWith('/api/auth/') ? null : trackWrite()
  const lane = laneOf(apiPath, init)
  const before = lane === null ? undefined : lanes.get(lane)
  let release: () => void = () => undefined
  if (lane !== null) {
    const settled = new Promise<void>((done) => {
      release = done
    })
    const mine = (before ?? Promise.resolve()).then(() => settled)
    lanes.set(lane, mine)
    void mine.then(() => {
      if (lanes.get(lane) === mine) lanes.delete(lane)
    })
  }
  let waiting = true
  return new Promise<WriteOutcome>((resolve) => {
    let slow: ReturnType<typeof setTimeout> | undefined
    let capTimer: ReturnType<typeof setTimeout> | undefined
    const settle = () => {
      clearTimeout(slow)
      clearTimeout(capTimer)
      tracked?.done()
      release()
    }
    const send = () => {
      if (init.signal?.aborted) {
        settle()
        if (waiting) resolve({ failure: aborted(init.signal.reason) })
        return
      }
      // Its clocks start now that it goes: a wait in its row's lane is no time on the way.
      if (tracked !== null) slow = setTimeout(tracked.slowNow, stillSavingMs())
      if (cap !== null) {
        capTimer = setTimeout(() => {
          waiting = false
          tracked?.pastCap()
          resolve({ unconfirmed: true })
        }, cap)
      }
      fetch(url, init).then(
        (answer) => {
          settle()
          if (waiting) resolve({ answer: guarded(answer) })
          else late.answered(answer)
        },
        (failure: unknown) => {
          settle()
          if (waiting) resolve({ failure })
          else late.failed()
        }
      )
    }
    if (before === undefined) {
      send()
      return
    }
    // An older write to this row is on its way: this one goes once it has settled. Its caller can
    // stop it meanwhile; it then never goes, and the row's next edit still waits for the older one.
    const queued = trackWaiting()
    let left = false
    const leave = () => {
      left = true
      queued()
      init.signal?.removeEventListener('abort', stop)
    }
    const stop = () => {
      if (left) return
      leave()
      settle()
      resolve({ failure: aborted(init.signal?.reason) })
    }
    if (init.signal?.aborted) {
      stop()
      return
    }
    init.signal?.addEventListener('abort', stop)
    void before.then(() => {
      if (left) return
      leave()
      send()
    })
  })
}

/**
 * The IANA zone the browser keeps its calendar in ("Europe/Zagreb"), sent to the Worker as
 * X-Time-Zone on every app-API request. The Worker's clock is UTC, so this is how it knows which
 * day "today" is for the person asking: what is due, what this month is, which date a write
 * without one gets (worker/src/local-date.ts). Undefined when the browser cannot say; the Worker
 * then uses the UTC calendar.
 */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

/**
 * The caller's headers, in whatever shape they came, plus the person's zone and the language the page
 * is in, unless one is set. The Worker answers in that language, its refusals too
 * (worker/src/request-language.ts), and keeps it on the account for what it writes later.
 */
function withZoneAndLanguage(headers: HeadersInit | undefined): Headers {
  const merged = new Headers(headers)
  const zone = browserTimeZone()
  if (zone && !merged.has('X-Time-Zone')) merged.set('X-Time-Zone', zone)
  if (!merged.has('X-Language')) merged.set('X-Language', language())
  return merged
}

/**
 * Dispatched on window when the Worker refuses a request because the account's address is not
 * confirmed (403 EMAIL_UNCONFIRMED). App shows Confirm your email (ConfirmEmailScreen) on it.
 */
export const EMAIL_UNCONFIRMED_EVENT = 'auth:email-unconfirmed'

/**
 * The code of a 403 the whole app answers, wherever it was asked: EMAIL_UNCONFIRMED (above) or
 * REAUTH_REQUIRED (core/reauth.ts). Undefined for any other answer. The caller still reads the body.
 */
async function refusalCode(response: Response): Promise<unknown> {
  if (response.status !== 403) return undefined
  try {
    return ((await response.clone().json()) as { code?: unknown } | null)?.code
  } catch {
    // Not JSON, so neither of them.
    return undefined
  }
}

/**
 * A write refused because the profile it names is gone: deleted, given a new id by a restore, or
 * no longer shared, in another tab or by its owner. The profile list is read again, and a tab
 * whose open profile went opens one that exists (App.tsx loadProfiles): that is how a tab hears of
 * a change no message of its own owner told it of.
 */
async function noteProfileGone(
  response: Response,
  apiPath: string,
  init: RequestInit | undefined
): Promise<void> {
  if (response.status !== 403) return
  // Writes only. A read answers it too in local-first (idb.ts ProfileGoneError), and a reader of
  // `profiles` (Accounts) reads again on the bump: a read that bumped it could start again forever.
  // Nothing re-sends a write on the bump, so no loop runs through here.
  const verb = (init?.method ?? 'GET').toUpperCase()
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS' || isReadSentAsPost(apiPath)) return
  try {
    const body = (await response.clone().json()) as { error?: unknown } | null
    if (body?.error === PROFILE_GONE_REFUSAL) invalidateEntity('profiles')
  } catch {
    // Not JSON: not that refusal.
  }
}

/** Where a proof is made (worker/src/routes/reauth.ts): an answer from there is the dialog's own. */
const PROOF_PATH = /^\/api\/auth\/reauth(?:[/?]|$)/

/**
 * What `send` answers, once the account knows who is asking. The Worker refuses a change to the
 * account without a fresh proof before it changes anything, so the same request can go again: the
 * person proves who they are, and it does, once. Cancelled, it rejects (cancelledByPerson).
 */
async function sendProved(apiPath: string, send: () => Promise<Response>): Promise<Response> {
  const response = await send()
  if (PROOF_PATH.test(apiPath) || (await refusalCode(response)) !== REAUTH_REQUIRED.code) {
    return response
  }
  noteAnswer()
  const proof = await askWhoItIs(() => apiFetch('/api/auth/me'))
  if (proof === 'cancelled') throw cancelledByPerson()
  return proof === 'proved' ? send() : response
}

/**
 * The profile a request names (X-Profile-Id): where its write lands. A change to a row of a
 * household view names the row's own profile, which need not be the active one.
 */
function namedProfile(headers: HeadersInit | undefined): number | undefined {
  if (!headers) return undefined
  const raw = new Headers(headers).get('X-Profile-Id')
  const id = raw ? Number(raw.split(',')[0]?.trim()) : Number.NaN
  return Number.isInteger(id) && id > 0 ? id : undefined
}

/**
 * Everything that must happen after a completed app-API request, in one place so the two storage
 * branches below cannot drift apart.
 */
function announceWrite(apiPath: string, init: RequestInit | undefined, ok: boolean): void {
  invalidateForRequest(apiPath, init?.method, ok, init?.body, namedProfile(init?.headers))
  announceDataChanged(apiPath, init?.method, ok)
}

/**
 * A read's answer, or the ApiError for none: no answer at all (a TypeError, "Failed to fetch",
 * which tells a person nothing), or none by its deadline, or past the caller's own time
 * (core/requestTimeout.ts): RequestTimeoutError, or offline if the device went offline meanwhile.
 * Any other abort is the caller's own doing and stays as it is.
 */
async function readAnswer(
  target: string,
  request: RequestInit,
  apiPath: string,
  init: RequestInit | undefined
): Promise<Response> {
  const sent = await readInTime(target, request, deadlineFor(apiPath, init) ?? READ_DEADLINE_MS)
  if ('answer' in sent) return sent.answer
  const error = sent.failure
  // The page is going: the browser cancelled what was on its way. Not a failure, so nothing logs
  // it and the connection notice does not hear of it (core/pageLeaving.ts).
  if (pageIsLeaving()) throw cancelledBy(error)
  const timedOut = sent.late || ranOutOfTime(error)
  if (timedOut || error instanceof TypeError) {
    // The connection notice decides whether that was one dropped request or no connection.
    noteNoAnswer()
    throw timedOut && window.navigator.onLine ? new RequestTimeoutError(error) : networkError(error)
  }
  throw error
}

/** A write its caller stopped waiting for, which went through after all. */
const LATE_SAVED = "A change Token Circles hadn't confirmed went through."
/** The same for a write that a second press adds again (core/onceKeys.ts has the others). */
const LATE_SAVED_MAYBE_TWICE = `${LATE_SAVED} If you made it again, check for a copy.`

/** A write its caller stopped waiting for, which Token Circles then refused or failed. */
export const LATE_REFUSED =
  "A change Token Circles hadn't confirmed didn't save. Make it again if you still want it."

/**
 * A late refusal said, unless it is an older send of an entry a newer send already saved with the
 * person's latest values (CLIENT_KEY_REUSED): that one changed nothing they still want.
 */
async function lateRefusal(answer: Response): Promise<void> {
  const body = (await answer.json().catch(() => null)) as { code?: unknown } | null
  if (body?.code === CLIENT_KEY_REUSED) return
  addToast(LATE_REFUSED, 'warning', { durationMs: 12_000 })
}

/**
 * A write's answer, or the ApiError for none. A write sent while the device was offline never
 * left it: offline, as before, and safe to send again. One sent online that got no answer, by
 * its cap or because the connection dropped, may have landed: WriteUnconfirmedError, and the data
 * it touches is read again now, and again when its answer comes if it does.
 */
async function writeAnswer(
  target: string,
  request: RequestInit,
  apiPath: string,
  init: RequestInit | undefined
): Promise<Response> {
  const sentOnline = window.navigator.onLine
  const dataChange = !apiPath.startsWith('/api/auth/')
  const once = onceKeyFor(apiPath, init)
  const headers = new Headers(request.headers)
  if (once !== null) headers.set(ONCE_HEADER, once.key)
  const sent = { ...request, headers }
  const outcome = await writeInTime(target, sent, apiPath, deadlineFor(apiPath, init), {
    answered: (answer) => {
      noteAnswer()
      if (!dataChange) return
      // Its caller was told it may still go through: how it ended is said, and what it touches is
      // read again either way.
      announceWrite(apiPath, init, true)
      const saved = once === null ? LATE_SAVED_MAYBE_TWICE : LATE_SAVED
      if (answer.ok) addToast(saved, 'info', { durationMs: 12_000 })
      else if (answer.status === 401) window.dispatchEvent(new Event('auth:required'))
      else void lateRefusal(answer)
    },
    failed: () => {
      // No answer after all: what it touches is read again, with no new words.
      if (dataChange) announceWrite(apiPath, init, true)
    },
  })
  if ('answer' in outcome) {
    once?.heard(outcome.answer)
    // A browser can send a request twice by itself: that one is nobody's second press.
    if (once?.again && outcome.answer.headers.has(REPLAYED_HEADER)) addToast(COUNTED_ONCE, 'info')
    return outcome.answer
  }
  once?.lost()
  const error = 'failure' in outcome ? outcome.failure : undefined
  if (pageIsLeaving()) throw cancelledBy(error)
  if ('failure' in outcome && !(error instanceof TypeError)) throw error
  noteNoAnswer()
  if (!sentOnline) throw networkError(error)
  // Whatever it changed may have changed: what shows it is read again.
  announceWrite(apiPath, init, true)
  throw new WriteUnconfirmedError(error, once !== null)
}

/**
 * Replacement for window.fetch that intercepts app-API calls in serverless mode.
 * In self-hosted mode, passes through to the real fetch.
 *
 * This is also where every successful write announces itself: both modes pass through here, and
 * so do both client surfaces (the typed `api.*` client and the raw `apiPost`/`apiPut`/`apiDelete`
 * helpers). One call site therefore covers the whole app and cannot be forgotten by a new
 * feature. See core/dataVersions.ts and core/dataChangedEvent.ts for why each matters.
 *
 * `mode` is the side that answers: the one in use, unless a caller names it. A move asks the
 * account while the app still runs on this browser's data (core/storage/accountBackup.ts).
 */
export async function apiFetch(
  url: string,
  init?: RequestInit,
  mode: StorageMode = getStorageMode()
): Promise<Response> {
  const apiPath = toApiPath(url)

  // Self-hosted: real fetch. Resolve app-API paths against VITE_API_URL — in deployed
  // server builds the API lives on a sibling subdomain (api.<domain>), not the SPA's own
  // origin. Default credentials to 'include' so the session cookie rides along cross-origin.
  if (mode === 'self-hosted') {
    if (apiPath) {
      const target = `${API_ORIGIN}${apiPath}`
      const request: RequestInit = {
        ...init,
        headers: withZoneAndLanguage(init?.headers),
        // Pin credentials last so a caller's own `init.credentials` can't override it
        // and silently drop the cross-origin session cookie.
        credentials: 'include',
      }
      const kind = requestKind(apiPath, init)
      const response = await sendProved(apiPath, () =>
        kind === 'read' || kind === 'long-read'
          ? readAnswer(target, request, apiPath, init)
          : writeAnswer(target, request, apiPath, init)
      )
      noteAnswer()
      announceWrite(apiPath, init, response.ok)
      await noteProfileGone(response, apiPath, init)
      // Only the Worker answers this; local-first has no account to confirm.
      if ((await refusalCode(response)) === 'EMAIL_UNCONFIRMED') {
        window.dispatchEvent(new Event(EMAIL_UNCONFIRMED_EVENT))
      }
      return response
    }
    return fetch(url, init)
  }

  // Serverless: route app-API calls to the IndexedDB-backed local router. Its chunk gets the read
  // deadline to arrive; the router bounds its own wait for the database (databaseOpen in idb.ts).
  if (apiPath) {
    const router = await withinTime(getLocalRouter(), deadlineFor('/api') ?? READ_DEADLINE_MS)
    const response = await router(apiPath, init)
    announceWrite(apiPath, init, response.ok)
    await noteProfileGone(response, apiPath, init)
    return response
  }

  // Non-API calls (CDN, external) pass through
  return fetch(url, init)
}
