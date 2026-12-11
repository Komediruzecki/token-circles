/**
 * bootRecovery — recognising the "a chunk that used to exist is now gone" family of errors, and
 * the one reload a page gets for them.
 *
 * The reload those errors trigger is `reloadToLatest` from @komediruzecki/pwa-kit, and its own
 * suite covers the ladder it climbs (adopt the waiting worker, else unregister, else reload
 * plainly). What is left here is the classifier, which is the half that decides whether any of
 * that happens at all — and which has to stay wide, because each browser words the same failure
 * differently — and which failures get the reload.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isChunkLoadError } from '../bootRecovery'
import type * as BootRecovery from '../bootRecovery'

const pwa = vi.hoisted(() => ({ reloadToLatest: vi.fn(() => Promise.resolve()) }))
vi.mock('@pwa-kit', () => ({ reloadToLatest: pwa.reloadToLatest }))

describe('isChunkLoadError', () => {
  it('matches the failed-dynamic-import error family', () => {
    const messages = [
      'Failed to fetch dynamically imported module: https://x/assets/a-1.js',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      "Failed to load module script: expected a JavaScript module but got MIME type 'text/html'",
      "Unexpected token '<'",
      'ChunkLoadError: Loading chunk 5 failed',
    ]
    for (const msg of messages) {
      expect(isChunkLoadError(new Error(msg))).toBe(true)
      expect(isChunkLoadError(msg)).toBe(true)
    }
  })

  // Vite's own error when a chunk's stylesheet does not load, which it raises before it asks for
  // the chunk's script: offline, both fail, and this is the one that arrives.
  it("matches Vite's failure to load a chunk's stylesheet", () => {
    const msg = 'Unable to preload CSS for https://x/assets/OrbitRail-a1.css'
    expect(isChunkLoadError(new Error(msg))).toBe(true)
    expect(isChunkLoadError(msg)).toBe(true)
  })

  it('rejects unrelated errors and empty input', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError('')).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
    expect(isChunkLoadError(42)).toBe(false)
  })
})

describe('the one reload for a chunk that failed', () => {
  let installed: Array<[string, EventListenerOrEventListenerObject]> = []

  /** A fresh copy of the module with its listeners on the window, as index.tsx installs them. */
  async function install(): Promise<typeof BootRecovery> {
    vi.resetModules()
    const recovery = await import('../bootRecovery')
    const add = vi.spyOn(window, 'addEventListener')
    recovery.installBootRecovery()
    installed = add.mock.calls.map(([type, listener]) => [type, listener])
    add.mockRestore()
    return recovery
  }

  afterEach(() => {
    for (const [type, listener] of installed) window.removeEventListener(type, listener)
    installed = []
    sessionStorage.clear()
    pwa.reloadToLatest.mockClear()
    vi.useRealTimers()
  })

  /** What Vite's preload helper does when a chunk or its stylesheet fails: it tells the window. */
  function preloadError(payload: unknown): Event {
    const event = new Event('vite:preloadError', { cancelable: true })
    Object.assign(event, { payload })
    window.dispatchEvent(event)
    return event
  }

  /** A chunk's failure that nothing handled. */
  function unhandled(reason: unknown): void {
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }))
  }

  const missing = (chunk: string) =>
    new TypeError(`Failed to fetch dynamically imported module: https://x/assets/${chunk}.js`)

  /** A chunk's request, to settle by hand. */
  function request() {
    let reject!: (reason: unknown) => void
    let resolve!: () => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it('reloads the page once for a chunk that fails, and quietens the failure', async () => {
    await install()
    expect(preloadError(missing('Transactions-b2')).defaultPrevented).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
    // Spent: the next failure is left to the page's boundaries.
    expect(preloadError(missing('Budgets-c3')).defaultPrevented).toBe(false)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('reloads nothing for a held request that fails: its part already offers a reload', async () => {
    vi.useFakeTimers()
    const { holdChunkReload } = await install()
    const rail = request()
    holdChunkReload(rail.promise)
    // Vite tells the window first; then, not told otherwise, it throws, and the request fails.
    const failure = missing('OrbitRail-a1')
    const event = preloadError(failure)
    rail.reject(failure)
    await vi.runAllTimersAsync()
    expect(event.defaultPrevented).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
    // The one reload is still there for the next chunk that fails.
    expect(preloadError(missing('Transactions-b2')).defaultPrevented).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('still reloads once for another chunk that fails while a request is held', async () => {
    vi.useFakeTimers()
    const { holdChunkReload } = await install()
    holdChunkReload(request().promise)
    preloadError(missing('Transactions-b2'))
    await vi.runAllTimersAsync()
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('holds back nothing once a held request has arrived', async () => {
    const { holdChunkReload } = await install()
    const rail = request()
    holdChunkReload(rail.promise)
    rail.resolve()
    await rail.promise
    expect(preloadError(missing('Transactions-b2')).defaultPrevented).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('treats a failure that nothing handled the same way', async () => {
    vi.useFakeTimers()
    const { holdChunkReload } = await install()
    const rail = request()
    holdChunkReload(rail.promise)
    holdChunkReload(request().promise)
    const failure = missing('OrbitRail-a1')
    rail.reject(failure)
    await vi.runAllTimersAsync()
    unhandled(failure)
    await vi.runAllTimersAsync()
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
    unhandled(missing('Transactions-b2'))
    await vi.runAllTimersAsync()
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })
})
