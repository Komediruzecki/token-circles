/**
 * API Fetch Interceptor
 * Routes API calls to either the real backend (self-hosted) or IndexedDB (serverless)
 */
import { networkError } from './apiError'
import { noteAnswer, noteNoAnswer } from './connectivity'
import { announceDataChanged } from './dataChangedEvent'
import { invalidateForRequest } from './dataVersions'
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
      let response: Response
      try {
        response = await fetch(`${API_ORIGIN}${apiPath}`, {
          ...init,
          headers: withTimeZone(init?.headers),
          // Pin credentials last so a caller's own `init.credentials` can't override it
          // and silently drop the cross-origin session cookie.
          credentials: 'include',
        })
      } catch (error) {
        // No answer at all: fetch rejects with a TypeError ("Failed to fetch"), which tells a
        // person nothing. Both client surfaces pass through here, so both get the same ApiError
        // for it (core/apiError.ts). So does a request whose time ran out with no answer
        // (core/requestTimeout.ts). Any other abort is the caller's own doing and stays as it is.
        if (error instanceof TypeError || ranOutOfTime(error, init?.signal)) {
          // The connection notice decides whether that was one dropped request or no connection.
          noteNoAnswer()
          throw networkError(error)
        }
        throw error
      }
      noteAnswer()
      announceWrite(apiPath, init, response.ok)
      // Only the Worker answers this; local-first has no account to confirm.
      await noteEmailUnconfirmed(response)
      return response
    }
    return fetch(url, init)
  }

  // Serverless: route app-API calls to the IndexedDB-backed local router
  if (apiPath) {
    const router = await getLocalRouter()
    const response = await router(apiPath, init)
    announceWrite(apiPath, init, response.ok)
    return response
  }

  // Non-API calls (CDN, external) pass through
  return fetch(url, init)
}
