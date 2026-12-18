/**
 * A dialog fetched ahead of the click (core/prefetchOnIdle.ts) and the one reload a page gets for
 * a chunk that is gone (core/bootRecovery.ts), with both modules as they run.
 *
 * Nobody asked for a prefetched dialog yet, so its failure reloads nothing on its own. But Solid's
 * lazy hands a click that comes while the request is still out that very request, and its failure
 * with the very same error: that one is the click's, and reloads once, as a click always did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as BootRecovery from '../bootRecovery'
import type * as PrefetchOnIdle from '../prefetchOnIdle'

const pwa = vi.hoisted(() => ({ reloadToLatest: vi.fn(() => Promise.resolve()) }))
vi.mock('@pwa-kit', () => ({ reloadToLatest: pwa.reloadToLatest }))

/** The listeners `installBootRecovery` put on the window, taken off again after each test. */
const onWindow: Array<[string, EventListenerOrEventListenerObject]> = []

/** Fresh copies of both modules, with recovery's listeners on the window as index.tsx puts them. */
async function install(): Promise<{
  recovery: typeof BootRecovery
  prefetch: typeof PrefetchOnIdle
}> {
  vi.resetModules()
  const recovery = await import('../bootRecovery')
  const prefetch = await import('../prefetchOnIdle')
  const add = vi.spyOn(window, 'addEventListener')
  recovery.installBootRecovery()
  for (const [type, listener] of add.mock.calls) onWindow.push([type, listener])
  add.mockRestore()
  return { recovery, prefetch }
}

/** What Vite's preload helper does when a chunk fails: it tells the window, then throws. */
function preloadError(payload: unknown): Event {
  const event = new Event('vite:preloadError', { cancelable: true })
  Object.assign(event, { payload })
  window.dispatchEvent(event)
  return event
}

const missing = (chunk: string) =>
  new TypeError(`Failed to fetch dynamically imported module: https://x/assets/${chunk}.js`)

/** A dialog whose chunk request is settled by hand: `preload` answers the same one each time. */
function dialog() {
  let reject!: (reason: unknown) => void
  const request = new Promise<{ default: () => null }>((_, rej) => {
    reject = rej
  })
  return { part: { preload: () => request }, reject }
}

describe('a dialog fetched ahead of the click, whose chunk fails', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    for (const [type, listener] of onWindow.splice(0)) window.removeEventListener(type, listener)
    sessionStorage.clear()
    pwa.reloadToLatest.mockClear()
    vi.useRealTimers()
  })

  it('reloads nothing while nobody has asked for the dialog', async () => {
    const { prefetch } = await install()
    const profile = dialog()
    void prefetch.prefetchParts([profile.part])
    const failure = missing('ProfileModal-a1')
    const event = preloadError(failure)
    profile.reject(failure)
    await vi.runAllTimersAsync()
    expect(event.defaultPrevented).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })

  it('reloads once for a click that came while the request was out, as a click always did', async () => {
    const { recovery, prefetch } = await install()
    const profile = dialog()
    void prefetch.prefetchParts([profile.part])
    // The click draws the dialog now, and Solid's lazy hands it the request already out.
    const failure = missing('ProfileModal-a1')
    preloadError(failure)
    profile.reject(failure)
    await vi.runAllTimersAsync()
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()

    // The dialog's boundary (OnDemand) gets the click's failure: the very error the prefetch had.
    expect(recovery.recoverFromChunkError(failure)).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })
})
