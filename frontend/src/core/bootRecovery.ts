/**
 * bootRecovery — the runtime half of the deploy-safety net (see index.html for the pre-JS half).
 *
 * After a deploy deletes the previous build's hashed chunks, a still-open client that navigates
 * to a lazy-loaded route tries to import a chunk that now 404s. Vite raises `vite:preloadError`;
 * left unhandled it surfaces as a blank route or an "Unexpected token '<'" parse error. We
 * recover by reloading ONCE, through `reloadToLatest` so the reload is guaranteed to land on the
 * build the origin actually serves rather than on the controlling worker's own precache — guarded
 * by a session flag so a genuinely broken build can't loop.
 *
 * Ordering: install this BEFORE the app renders so it wins the race against the ErrorBoundary's
 * own unhandledrejection handler — a quiet reload beats a crash modal for a stale chunk. If we've
 * already reloaded this session and it still fails, we stand down and let the ErrorBoundary show
 * its recovery screen.
 */

import { reloadToLatest } from '@pwa-kit'
import { createSignal } from 'solid-js'

declare global {
  interface Window {
    __APP_BOOTED__?: boolean
  }
}

const RELOAD_GUARD_KEY = 'tc-chunk-reloaded'

/**
 * How long the ErrorBoundary suppression may outlive the reload request. reloadToLatest's
 * slowest path is bounded (~4s waiting for controllerchange before it falls back), so a page
 * still alive this much later is NOT reloading — the flag must release, or every later failure
 * would be swallowed silently for the life of the page.
 */
const RECOVERY_IN_FLIGHT_MAX_MS = 10_000

/**
 * True from the moment a quiet chunk-failure reload has been initiated until the page actually
 * goes (or the deadline above passes). The ErrorBoundary consults this so the same failure that
 * triggered the reload does not also raise the crash modal — a flash of "App Crashed" over a
 * page that is about to recover. A signal, not a boolean: the boundary's fallback renders
 * nothing while this is true and must re-render the modal if the reload never lands.
 */
const [recoveryInFlight, setRecoveryInFlight] = createSignal(false)

export function isChunkRecoveryInFlight(): boolean {
  return recoveryInFlight()
}

function hasReloadedThisSession(): boolean {
  try {
    return sessionStorage.getItem(RELOAD_GUARD_KEY) === '1'
  } catch {
    return false
  }
}

function markReloaded(): void {
  try {
    sessionStorage.setItem(RELOAD_GUARD_KEY, '1')
  } catch {
    /* private mode / storage disabled — fall through, worst case one extra reload */
  }
}

/**
 * Offline, a chunk that fails was never on this device: no deploy replaced it, and a reload would
 * land on the same page without it, or on the browser's own offline page. WKWebView keeps the page
 * when that reload fails, which on iPhone left the crash screen's Reload dead behind it.
 */
function offlineNow(): boolean {
  try {
    return !window.navigator.onLine
  } catch {
    return false
  }
}

/**
 * Whether a reload asked for now is sure to happen: a worker serves this page, so the kit reloads
 * it from its cache at worst, or there is no worker at all, so the kit navigates to a fresh address.
 * A worker that is registered but does not control the page is neither: with an origin that does
 * not answer, the kit reloads nothing (`'offline'`).
 */
function reloadIsCertain(): boolean {
  try {
    if (!('serviceWorker' in window.navigator)) return true
    return window.navigator.serviceWorker.controller !== null
  } catch {
    return false
  }
}

/**
 * Reload once to pick up the new build; if we already tried this session, give up (no loop).
 * Returns whether a reload is now on its way. Offline it is not: the failure shows instead, and
 * the crash screen says offline and reloads once the connection is back (ErrorBoundary.tsx).
 */
function reloadForNewBuild(): boolean {
  if (hasReloadedThisSession()) return false
  if (offlineNow()) return false
  markReloaded()
  setRecoveryInFlight(true)
  window.setTimeout(() => setRecoveryInFlight(false), RECOVERY_IN_FLIGHT_MAX_MS)
  // `reloadToLatest`, never `location.reload()`. The worker serves navigations from its own
  // precache, so a plain reload after the origin has dropped this build's chunks re-serves the
  // same dead shell and fails identically, forever. It adopts a waiting worker if there is one,
  // and unregisters first if there is not. The guard is already set, so extra chunk failures
  // arriving while it works cannot queue another reload.
  void reloadToLatest().then(
    (outcome) => {
      // Nothing to load from: the page stays, so the failure must show, and the one reload is
      // given back for when the connection does answer.
      if (outcome === 'offline') {
        setRecoveryInFlight(false)
        clearReloadGuard()
      }
    },
    () => {
      setRecoveryInFlight(false)
    }
  )
  return true
}

/**
 * Chunk requests whose failure is held back from the automatic reload, and how each has ended so
 * far: one whose part already says that it did not load (ChunkBoundary, once a request has stalled
 * past CHUNK_WAIT_MS), or one fetched ahead of a click (`ahead`, core/prefetchOnIdle.ts).
 */
const held: Array<{
  readonly request: Promise<unknown>
  readonly ahead: boolean
  state: 'open' | 'arrived' | 'failed'
  failure?: unknown
}> = []

/**
 * Hold a stalled chunk request's failure back from the automatic reload. Its part already stands
 * in with a reload of its own, and the page may hold something half typed by the time it fails:
 * reloading it by itself would lose that. Every other chunk keeps its reload.
 */
export function holdChunkReload(request: Promise<unknown>): void {
  hold(request, false)
}

/**
 * Hold the failure of a chunk fetched ahead of any click (core/prefetchOnIdle.ts) back from the
 * automatic reload, until a part asks for it. Nobody wanted the part yet, and the page may hold
 * something half typed. A click that comes while the request is still out is handed that very
 * request by Solid's lazy, and fails with the very same error: that failure is the click's, and
 * its part's boundary reloads once (recoverFromChunkError), as a click always did.
 */
export function holdPrefetchReload(request: Promise<unknown>): void {
  hold(request, true)
}

function hold(request: Promise<unknown>, ahead: boolean): void {
  if (held.some((entry) => entry.request === request)) return
  const entry: (typeof held)[number] = { request, ahead, state: 'open' }
  held.push(entry)
  request.then(
    () => {
      entry.state = 'arrived'
    },
    (failure: unknown) => {
      entry.state = 'failed'
      entry.failure = failure
    }
  )
}

/**
 * Whether a held request failed with this, the very error Vite or the browser reported. For a
 * part's own boundary (`forPart`), a prefetch is not held: the part asked for it.
 */
function failedWhileHeld(failure: unknown, forPart = false): boolean {
  return held.some(
    (entry) => entry.state === 'failed' && entry.failure === failure && !(forPart && entry.ahead)
  )
}

/**
 * Whether a chunk's failure is left as it is, instead of being quietened and reloaded for now:
 * - a held request's failure: its part keeps its place, and says so;
 * - any failure while a held request is still open, for one task. If the held request is the one
 *   that failed, it fails with this very error before then, and the reload goes ahead only if not.
 */
function heldBack(failure: unknown): boolean {
  if (failedWhileHeld(failure)) return true
  if (!held.some((entry) => entry.state === 'open')) return false
  window.setTimeout(() => {
    if (!failedWhileHeld(failure)) reloadForNewBuild()
  }, 0)
  return true
}

/** True for the "a chunk/module that used to exist is now gone" family of errors. */
export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!msg) return false
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Failed to load module script/i.test(msg) ||
    // Vite's preload helper, when a chunk's stylesheet does not load: the chunk is gone all the same.
    /Unable to preload CSS/i.test(msg) ||
    /'text\/html'/i.test(msg) ||
    /Unexpected token '<'/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  )
}

/**
 * Trigger the one-time stale-chunk reload when an ErrorBoundary catches a rejected lazy() import
 * directly. Solid's lazy() handles the dynamic import promise internally, so window
 * unhandledrejection never fires for it; without this, a lazy route whose chunk vanished after a
 * deploy would never trigger bootRecovery when vite:preloadError did not intercept it.
 *
 * Returns true if recovery is now in flight (started here or already running), false if `err` is
 * not a chunk load error, belongs to a held ChunkBoundary request, or recovery already ran once
 * this session.
 */
export function recoverFromChunkError(err: unknown): boolean {
  if (!isChunkLoadError(err)) return false
  if (failedWhileHeld(err, true)) return false
  if (recoveryInFlight()) return true
  return reloadForNewBuild()
}

/**
 * A successful reload clears the guard so a LATER deploy in the same long-lived session can
 * auto-recover again. Called once the app has booted and settled.
 */
function clearReloadGuard(): void {
  try {
    sessionStorage.removeItem(RELOAD_GUARD_KEY)
  } catch {
    /* ignore */
  }
}

/** Install the runtime recovery listeners. Call once, as early as possible. */
export function installBootRecovery(): void {
  // Vite's signal for a failed dynamic import (lazy routes/components). preventDefault stops it
  // rethrowing; we reload to fetch the current chunk graph. Only prevented when we WILL reload:
  // a prevented event makes Vite resolve the import as `undefined`, which surfaces later as a
  // generic TypeError ("reading 'default'") that nothing can classify as a stale chunk. When
  // recovery has stood down, the original error must rethrow so the ErrorBoundary can show its
  // update-flavoured modal instead of a bare crash. A held request's failure is not prevented
  // either: its part's boundary catches it (holdChunkReload).
  window.addEventListener('vite:preloadError', (event) => {
    if (hasReloadedThisSession()) return
    // Offline there is no reload to quieten the failure for: it goes on to its boundary.
    if (offlineNow()) return
    if (heldBack(event.payload)) return
    // Quietened only for a reload that is sure to happen: a quietened import resolves as
    // undefined, so if the kit then reloads nothing, the page is left on a TypeError ("Something
    // went wrong") instead of the chunk's own failure, which the crash screen reads as offline.
    // Otherwise the failure goes on to its boundary while the reload is tried, and the boundary
    // stays quiet until the reload has either happened or found nothing to load from.
    if (reloadIsCertain()) event.preventDefault()
    reloadForNewBuild()
  })

  // Belt-and-suspenders: a rejection that looks like a stale-chunk import (some browsers surface
  // the failure this way rather than via vite:preloadError).
  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason)) {
      if (offlineNow()) return
      if (heldBack(event.reason)) return
      reloadForNewBuild()
    }
  })
}

/**
 * Signal a successful boot so the pre-JS watchdog in index.html stands down, and release the
 * chunk-reload guard once we're clearly healthy (a short delay avoids clearing it if the very
 * first post-boot navigation immediately fails again).
 */
export function markBooted(): void {
  window.__APP_BOOTED__ = true
  // A slow start can finish under index.html's watchdog panel (it gives the origin 3 s to answer):
  // the app is here now, so the panel goes.
  document.getElementById('tc-recovery')?.remove()
  window.setTimeout(clearReloadGuard, 10_000)
}
