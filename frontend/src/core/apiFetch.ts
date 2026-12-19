/**
 * API Fetch Interceptor
 * Routes API calls to either the real backend (self-hosted) or IndexedDB (serverless)
 */
import { networkError, RequestTimeoutError } from './apiError'
import { noteAnswer, noteNoAnswer } from './connectivity'
import { announceDataChanged } from './dataChangedEvent'
import { invalidateForRequest } from './dataVersions'
import { withinTime } from './loadFailure'
import { pageIsLeaving } from './pageLeaving'
import { ranOutOfTime } from './requestTimeout'
import { getStorageMode } from './storage/storageFactory'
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
 * How long a request to the Worker may take, its answer's body included, before it fails with
 * RequestTimeoutError. fetch has no timeout of its own: on a stalled phone connection a request
 * neither answers nor fails, and whatever waits on it (the boot screen, a page, a card) waited too.
 *
 * - A read, 20 s. The Worker answers a read from D1 in well under a second; 20 s is a slow phone
 *   connection and a cold start several times over, and the wait a Dashboard card already had
 *   (WIDGET_TIMEOUT_MS in core/loadFailure.ts), so a card and its request give up together.
 * - A write, 30 s. A few rows, but a write that gives up early may still land, and the person then
 *   sends it again, so it waits longer than a read before saying so.
 * - A long request, 2 minutes (LONG_REQUEST below, and any body that is not JSON text: a file):
 *   imports, restores, uploads, exports, PDF reports and changes to many rows at once. They move a
 *   whole file or an account's rows; a few MB on a slow phone upload take tens of seconds.
 */
export const READ_DEADLINE_MS = 20_000
export const WRITE_DEADLINE_MS = 30_000
export const LONG_DEADLINE_MS = 120_000

/**
 * The paths whose requests are long: `/api/import` and its steps (not `/api/import-rules` and the
 * other lists named import-something), exports, PDF reports, a receipt's upload and its file, the
 * erase-everything routes, and the changes to many transactions at once.
 */
const LONG_REQUEST: readonly RegExp[] = [
  /^\/api\/import(?:[/?]|$)/,
  /^\/api\/(?:export|clear-all|profile\/data|profiles\/reseed-demo|transfer-reviews\/scan|v1\/import)/,
  /^\/api\/reports\/[^?]*pdf/,
  /^\/api\/receipts\/(?:upload|\d+\/file)/,
  /^\/api\/transactions\/(?:bulk|reconcile)/,
]

let deadlineForTest: number | null = null

/** Tests only: one deadline for every request, so a request that never answers fails in `ms`. */
export function __setRequestDeadlinesForTest(ms: number | null): void {
  deadlineForTest = ms
}

/** The deadline for a request to `apiPath` (`/api/...`) sent with `init`. */
export function deadlineFor(apiPath: string, init?: RequestInit): number {
  if (deadlineForTest !== null) return deadlineForTest
  const body = init?.body
  if (
    LONG_REQUEST.some((pattern) => pattern.test(apiPath)) ||
    (body !== undefined && body !== null && typeof body !== 'string')
  ) {
    return LONG_DEADLINE_MS
  }
  const method = (init?.method ?? 'GET').toUpperCase()
  return method === 'GET' || method === 'HEAD' ? READ_DEADLINE_MS : WRITE_DEADLINE_MS
}

/** Statuses whose answer has no body: a Response cannot be built with one. */
const NO_BODY = [204, 205, 304]

/**
 * `fetch`, ended at `ms`: the answer with its body read in full, so the deadline covers a body that
 * stalls halfway as well as an answer that never comes. Ending it aborts the request, and rejects
 * at once even where the fetch ignores its signal. The caller's own signal stops it too, with the
 * caller's reason. `late()` says whether the deadline is what ended it.
 */
async function fetchInTime(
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
        reject(controller.signal.reason as Error)
      }
      if (controller.signal.aborted) stop()
      controller.signal.addEventListener('abort', stop)
      fetch(url, { ...init, signal: controller.signal })
        .then(async (sent) => {
          const body = NO_BODY.includes(sent.status) ? null : await sent.arrayBuffer()
          resolve(
            new Response(body, {
              status: sent.status,
              statusText: sent.statusText,
              headers: sent.headers,
            })
          )
        })
        .catch(reject)
    })
    return { answer }
  } catch (failure) {
    return { failure, late }
  } finally {
    clearTimeout(timer)
    caller?.removeEventListener('abort', follow)
  }
}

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
 * The IANA zone the browser keeps its calendar in ("Europe/Zagreb"), sent to the Worker as
 * X-Time-Zone on every app-API request. The Worker's clock is UTC, so this is how it knows which
 * day "today" is for the person asking: what is due, what this month is, which date a write
 * without one gets (worker/src/local-date.ts). Undefined when the browser cannot say; the Worker
 * then uses the UTC calendar.
 */
function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

/** The caller's headers, in whatever shape they came, plus the person's zone unless one is set. */
function withTimeZone(headers: HeadersInit | undefined): Headers {
  const merged = new Headers(headers)
  const zone = browserTimeZone()
  if (zone && !merged.has('X-Time-Zone')) merged.set('X-Time-Zone', zone)
  return merged
}

/**
 * Dispatched on window when the Worker refuses a request because the account's address is not
 * confirmed (403 EMAIL_UNCONFIRMED). App shows Confirm your email (ConfirmEmailScreen) on it.
 */
export const EMAIL_UNCONFIRMED_EVENT = 'auth:email-unconfirmed'

/** Say so when `response` is the Worker refusing an account whose address is not confirmed. */
async function noteEmailUnconfirmed(response: Response): Promise<void> {
  if (response.status !== 403) return
  try {
    const body = (await response.clone().json()) as { code?: unknown } | null
    if (body?.code === 'EMAIL_UNCONFIRMED') window.dispatchEvent(new Event(EMAIL_UNCONFIRMED_EVENT))
  } catch {
    // Not JSON, so not that refusal.
  }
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
 * Replacement for window.fetch that intercepts app-API calls in serverless mode.
 * In self-hosted mode, passes through to the real fetch.
 *
 * This is also where every successful write announces itself: both modes pass through here, and
 * so do both client surfaces (the typed `api.*` client and the raw `apiPost`/`apiPut`/`apiDelete`
 * helpers). One call site therefore covers the whole app and cannot be forgotten by a new
 * feature. See core/dataVersions.ts and core/dataChangedEvent.ts for why each matters.
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const mode: StorageMode = getStorageMode()
  const apiPath = toApiPath(url)

  // Self-hosted: real fetch. Resolve app-API paths against VITE_API_URL — in deployed
  // server builds the API lives on a sibling subdomain (api.<domain>), not the SPA's own
  // origin. Default credentials to 'include' so the session cookie rides along cross-origin.
  if (mode === 'self-hosted') {
    if (apiPath) {
      const sent = await fetchInTime(
        `${API_ORIGIN}${apiPath}`,
        {
          ...init,
          headers: withTimeZone(init?.headers),
          // Pin credentials last so a caller's own `init.credentials` can't override it
          // and silently drop the cross-origin session cookie.
          credentials: 'include',
        },
        deadlineFor(apiPath, init)
      )
      if ('failure' in sent) {
        const error = sent.failure
        // The page is going: the browser cancelled what was on its way. Not a failure, so nothing
        // logs it and the connection notice does not hear of it (core/pageLeaving.ts).
        if (pageIsLeaving()) {
          const cancelled = networkError(error)
          cancelled.cancelled = true
          cancelled.__handled = true
          throw cancelled
        }
        // No answer at all: fetch rejects with a TypeError ("Failed to fetch"), which tells a
        // person nothing. Both client surfaces pass through here, so both get the same ApiError
        // for it (core/apiError.ts). A request past its deadline, or past the caller's own time
        // (core/requestTimeout.ts), is a RequestTimeoutError, or offline if the device went
        // offline meanwhile. Any other abort is the caller's own doing and stays as it is.
        const timedOut = sent.late || ranOutOfTime(error, init?.signal)
        if (timedOut || error instanceof TypeError) {
          // The connection notice decides whether that was one dropped request or no connection.
          noteNoAnswer()
          throw timedOut && window.navigator.onLine
            ? new RequestTimeoutError(error)
            : networkError(error)
        }
        throw error
      }
      const response = sent.answer
      noteAnswer()
      announceWrite(apiPath, init, response.ok)
      // Only the Worker answers this; local-first has no account to confirm.
      await noteEmailUnconfirmed(response)
      return response
    }
    return fetch(url, init)
  }

  // Serverless: route app-API calls to the IndexedDB-backed local router. Its chunk gets the read
  // deadline to arrive; the router bounds its own wait for the database (databaseOpen in idb.ts).
  if (apiPath) {
    const router = await withinTime(getLocalRouter(), deadlineFor('/api', undefined))
    const response = await router(apiPath, init)
    announceWrite(apiPath, init, response.ok)
    return response
  }

  // Non-API calls (CDN, external) pass through
  return fetch(url, init)
}
