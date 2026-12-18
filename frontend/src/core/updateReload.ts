/**
 * updateReload — what the page shows between "Reload" and the new version taking over.
 *
 * `reloadToLatest` (pwa-kit) adopts the waiting service worker and reloads once it takes control.
 * That swap is not instant: the worker has to activate, and when it has not finished installing
 * the kit waits for it, or unregisters and reloads from the network. Before this module the toast
 * vanished on tap and the page sat unchanged for those seconds, which reads as a dead button. Now
 * the tap raises an overlay at once, and the same state machine covers the two ways it can go
 * wrong:
 *
 *   idle ──start──▶ updating ──slow──▶ slow ──fallback──▶ (plain reload) ──give-up──▶ failed
 *     │                  │                                                             │
 *     │                  └──lost (no connection)──▶ failed (offline) ──connection back──▶ retry
 *     └──start while offline──▶ failed (offline)              retry ◀── failed ── dismiss ──▶ idle
 *
 * - `slow` only changes the wording, so a long wait still says something true.
 * - `fallback` fires when `reloadToLatest` has not reloaded the page by then. It does a plain
 *   `location.reload()`, which always navigates, even if that lands on the cached build.
 * - `give-up` fires when even that did not unload the page. The overlay then says what to do,
 *   unless the connection went meanwhile: then it is `lost`, and says offline.
 * - Offline at the tap, the kit could only reload the cached build, so the overlay says so
 *   instead of pretending to update. `lost` is the same for a connection that drops after the
 *   tap: the kit found nothing to load from, so it reloaded nothing.
 * - An offline notice carries on by itself once the connection is back (connectivity.ts). One
 *   the person dismissed stays dismissed; the next version check raises the update notice again.
 *
 * The transition function is pure and unit-tested; `startUpdateReload` owns the timers.
 */
import { reloadToLatest } from '@pwa-kit'
import { createSignal } from 'solid-js'
import { whenReachable } from './connectivity'

export type UpdatePhase =
  | { kind: 'idle' }
  /** The tap landed; the kit is adopting the new worker. `slow` once it is taking a while. */
  | { kind: 'updating'; slow: boolean }
  /** The update did not take over. `offline`: never started; `stuck`: the reload did not happen. */
  | { kind: 'failed'; reason: 'offline' | 'stuck' }

export type UpdateEvent =
  | { type: 'start'; online: boolean }
  | { type: 'slow' }
  | { type: 'give-up' }
  | { type: 'lost' }
  | { type: 'dismiss' }

/** After this long the overlay admits the update is taking a while. */
export const SLOW_AFTER_MS = 4_000
/**
 * When the graceful path has not reloaded by now, reload plainly. The kit's own worst case is a
 * network update() plus 2.5 s for the install plus 4 s for the controller swap, so this leaves it
 * room to finish on its own first.
 */
export const FALLBACK_RELOAD_AFTER_MS = 10_000
/** When even the plain reload has not unloaded the page by now, say what to do instead. */
export const GIVE_UP_AFTER_MS = 20_000

/** Pure transition function of the update overlay (unit-tested in isolation). */
export function nextUpdatePhase(phase: UpdatePhase, event: UpdateEvent): UpdatePhase {
  switch (event.type) {
    case 'start':
      // A second tap while one update is running is ignored; a tap after a failure is a retry.
      if (phase.kind === 'updating') return phase
      return event.online
        ? { kind: 'updating', slow: false }
        : { kind: 'failed', reason: 'offline' }
    case 'slow':
      return phase.kind === 'updating' ? { kind: 'updating', slow: true } : phase
    case 'give-up':
      return phase.kind === 'updating' ? { kind: 'failed', reason: 'stuck' } : phase
    case 'lost':
      return phase.kind === 'updating' ? { kind: 'failed', reason: 'offline' } : phase
    case 'dismiss':
      // Only a failure can be dismissed: an update in flight is about to replace the page.
      return phase.kind === 'failed' ? { kind: 'idle' } : phase
  }
}

const [updatePhase, setUpdatePhase] = createSignal<UpdatePhase>({ kind: 'idle' })
/** What the update overlay shows; `idle` renders nothing. */
export { updatePhase }

let timers: ReturnType<typeof setTimeout>[] = []

function clearTimers(): void {
  for (const timer of timers) clearTimeout(timer)
  timers = []
}

function dispatch(event: UpdateEvent): UpdatePhase {
  const next = nextUpdatePhase(updatePhase(), event)
  setUpdatePhase(next)
  return next
}

export interface StartUpdateDeps {
  /** Test seam: defaults to pwa-kit's `reloadToLatest`; `'offline'` means it reloaded nothing. */
  reloadToLatest?: () => Promise<unknown>
  /** Test seam: defaults to `location.reload()`. */
  plainReload?: () => void
  /** Test seam: defaults to `navigator.onLine`. */
  online?: () => boolean
  /** Test seam: defaults to connectivity's `whenReachable`. */
  whenOnline?: () => Promise<void>
}

let retryArmed = false

/**
 * Carry on once the connection is back, if the overlay still says offline by then: a notice the
 * person dismissed stays dismissed.
 */
function retryWhenOnline(deps: StartUpdateDeps): void {
  if (retryArmed) return
  retryArmed = true
  void (deps.whenOnline ?? whenReachable)().then(() => {
    retryArmed = false
    const phase = updatePhase()
    if (phase.kind === 'failed' && phase.reason === 'offline') {
      startUpdateReload({ ...deps, online: () => true })
    }
  })
}

/**
 * Move to the new version, with visible progress. Safe to call repeatedly: a call while an update
 * is already running does nothing, and a call after a failure tries again.
 */
export function startUpdateReload(deps: StartUpdateDeps = {}): void {
  const before = updatePhase()
  const isOnline = deps.online ?? (() => window.navigator.onLine)
  const next = dispatch({ type: 'start', online: isOnline() })
  if (next.kind === 'failed' && next.reason === 'offline') {
    retryWhenOnline(deps)
    return
  }
  if (next.kind !== 'updating' || before.kind === 'updating') return

  const plainReload =
    deps.plainReload ??
    (() => {
      window.location.reload()
    })
  const lost = () => {
    clearTimers()
    dispatch({ type: 'lost' })
    retryWhenOnline(deps)
  }
  clearTimers()
  timers.push(
    setTimeout(() => dispatch({ type: 'slow' }), SLOW_AFTER_MS),
    setTimeout(() => {
      if (updatePhase().kind === 'updating') plainReload()
    }, FALLBACK_RELOAD_AFTER_MS),
    setTimeout(() => {
      if (updatePhase().kind !== 'updating') return
      // The connection went while it waited: that is what to say, and the retry is automatic.
      if (!isOnline()) {
        lost()
        return
      }
      if (dispatch({ type: 'give-up' }).kind === 'failed') clearTimers()
    }, GIVE_UP_AFTER_MS)
  )
  // A retry after `stuck` runs the whole ladder again: the kit forgets a reload that went nowhere
  // (pwa-kit's requestReload), so it is no longer a guard that swallows the second attempt.
  // The kit never rejects by design, but a throw here must still end in a reload, not a spinner.
  void (deps.reloadToLatest ?? reloadToLatest)().then(
    (outcome) => {
      // Nothing to load from: no network, and no worker to serve the page. It reloaded nothing.
      if (outcome === 'offline' && updatePhase().kind === 'updating') lost()
    },
    () => {
      plainReload()
    }
  )
}

/** Close the failure notice; the update toast comes back on the next version check. */
export function dismissUpdateFailure(): void {
  if (dispatch({ type: 'dismiss' }).kind === 'idle') clearTimers()
}

/** Test seam: forget all state between tests. */
export function resetUpdateReloadForTests(): void {
  clearTimers()
  retryArmed = false
  setUpdatePhase({ kind: 'idle' })
}
