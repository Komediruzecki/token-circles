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

/** The listeners `install` put on the window, taken off again after each test. */
const onWindow: Array<[string, EventListenerOrEventListenerObject]> = []

/** A fresh copy of the module with its listeners on the window, as index.tsx installs them. */
async function install(): Promise<typeof BootRecovery> {
  vi.resetModules()
  const recovery = await import('../bootRecovery')
  const add = vi.spyOn(window, 'addEventListener')
  recovery.installBootRecovery()
  for (const [type, listener] of add.mock.calls) onWindow.push([type, listener])
  add.mockRestore()
  return recovery
}

function takeListenersOff(): void {
  for (const [type, listener] of onWindow.splice(0)) window.removeEventListener(type, listener)
}

/** What Vite's preload helper does when a chunk or its stylesheet fails: it tells the window. */
function preloadError(payload: unknown): Event {
  const event = new Event('vite:preloadError', { cancelable: true })
  Object.assign(event, { payload })
  window.dispatchEvent(event)
  return event
}

describe('the one reload for a chunk that failed', () => {
  afterEach(() => {
    takeListenersOff()
    sessionStorage.clear()
    pwa.reloadToLatest.mockClear()
    vi.useRealTimers()
  })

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

describe('recoverFromChunkError', () => {
  async function freshRecovery(): Promise<typeof BootRecovery> {
    vi.resetModules()
    return import('../bootRecovery')
  }

  afterEach(() => {
    sessionStorage.clear()
    pwa.reloadToLatest.mockClear()
    vi.useRealTimers()
  })

  const missing = (chunk: string) =>
    new TypeError(`Failed to fetch dynamically imported module: https://x/assets/${chunk}.js`)

  it('reloads once and marks recovery in flight for a chunk load error', async () => {
    const recovery = await freshRecovery()
    const err = missing('Transactions-b2')

    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(recovery.recoverFromChunkError(err)).toBe(true)
    expect(recovery.isChunkRecoveryInFlight()).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)

    // Already in flight: returns true without triggering a second reload.
    expect(recovery.recoverFromChunkError(missing('Budgets-c3'))).toBe(true)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('stands down once this session has already reloaded', async () => {
    sessionStorage.setItem('tc-chunk-reloaded', '1')
    const recovery = await freshRecovery()

    expect(recovery.recoverFromChunkError(missing('Transactions-b2'))).toBe(false)
    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })

  it('ignores non-chunk errors', async () => {
    const recovery = await freshRecovery()

    expect(recovery.recoverFromChunkError(new Error('Cannot read properties of undefined'))).toBe(
      false
    )
    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })

  it('does not reload for a held ChunkBoundary request that already failed', async () => {
    const recovery = await freshRecovery()
    const failure = missing('OrbitRail-a1')
    const rejected = Promise.reject(failure)
    recovery.holdChunkReload(rejected)
    // Wait for the rejection handler inside holdChunkReload to record the failure.
    await rejected.catch(() => undefined)

    expect(recovery.recoverFromChunkError(failure)).toBe(false)
    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })
})

/**
 * Offline, a chunk that fails was never on this device: no deploy replaced it, and a reload would
 * land on the same page without it, or on the browser's offline page. On iPhone on 18 Dec 2026 the
 * automatic reload went nowhere and left its flag set, so the crash screen's own Reload did nothing
 * afterwards. The failure is shown instead, and the crash screen waits for the connection.
 */
describe('a chunk that fails offline', () => {
  const goOffline = () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
  }
  afterEach(() => {
    takeListenersOff()
    Reflect.deleteProperty(window.navigator, 'onLine')
    sessionStorage.clear()
    pwa.reloadToLatest.mockClear()
  })

  const missing = (chunk: string) =>
    new TypeError(`Failed to fetch dynamically imported module: https://x/assets/${chunk}.js`)

  it('reloads nothing, lets the failure through and keeps the one reload for later', async () => {
    goOffline()
    await install()

    const event = preloadError(missing('Transactions-b2'))

    expect(event.defaultPrevented).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
    expect(sessionStorage.getItem('tc-chunk-reloaded')).toBeNull()
  })

  it('reloads nothing for a page boundary either, and marks no recovery in flight', async () => {
    goOffline()
    const recovery = await install()

    expect(recovery.recoverFromChunkError(missing('Budgets-c3'))).toBe(false)
    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })

  it('reloads nothing for a failure nobody handled', async () => {
    goOffline()
    await install()

    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: missing('OrbitRail-a1') })
    )

    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
  })

  it('stops holding the crash screen back when the reload finds nothing to load from', async () => {
    pwa.reloadToLatest.mockResolvedValueOnce('offline' as never)
    const recovery = await install()

    expect(recovery.recoverFromChunkError(missing('Budgets-c3'))).toBe(true)
    await Promise.resolve()
    await Promise.resolve()

    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
  })
})

/**
 * Review of #878: `vite:preloadError` was quietened before the reload's outcome was known. With a
 * worker registered that does not control the page, and an origin that does not answer (wifi
 * with no internet behind it), the kit reloads nothing ('offline'), and the quietened import had
 * already resolved as undefined: the page ended on "Something went wrong" instead of the offline
 * screen, with the one reload spent.
 */
describe('quieting a chunk failure only for a reload that is certain', () => {
  /** A registered worker: `controller` null when it does not serve this page. */
  const worker = (controller: object | null) => {
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { controller },
    })
  }

  afterEach(() => {
    takeListenersOff()
    Reflect.deleteProperty(window.navigator, 'serviceWorker')
    sessionStorage.clear()
    pwa.reloadToLatest.mockReset()
    pwa.reloadToLatest.mockImplementation(() => Promise.resolve())
  })

  const missing = (chunk: string) =>
    new TypeError(`Failed to fetch dynamically imported module: https://x/assets/${chunk}.js`)

  it('lets the failure through when no worker controls the page, and still tries the reload', async () => {
    worker(null)
    await install()

    expect(preloadError(missing('Transactions-b2')).defaultPrevented).toBe(false)
    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('quietens it when a worker controls the page: a reload from its cache always happens', async () => {
    worker({})
    await install()

    expect(preloadError(missing('Transactions-b2')).defaultPrevented).toBe(true)
  })

  it('gives the one reload back when the kit found nothing to load from', async () => {
    worker(null)
    pwa.reloadToLatest.mockResolvedValueOnce('offline' as never)
    const recovery = await install()

    preloadError(missing('Transactions-b2'))
    await Promise.resolve()
    await Promise.resolve()

    expect(recovery.isChunkRecoveryInFlight()).toBe(false)
    expect(sessionStorage.getItem('tc-chunk-reloaded')).toBeNull()
  })
})

describe('markBooted', () => {
  it("takes index.html's watchdog panel down when the app boots under it", async () => {
    vi.resetModules()
    const recovery = await import('../bootRecovery')
    const panel = document.createElement('div')
    panel.id = 'tc-recovery'
    document.body.appendChild(panel)

    recovery.markBooted()

    expect(document.getElementById('tc-recovery')).toBeNull()
    expect(window.__APP_BOOTED__).toBe(true)
  })
})
