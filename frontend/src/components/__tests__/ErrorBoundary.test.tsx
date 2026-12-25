/**
 * ErrorBoundary — the crash modal must not race the quiet chunk-failure reload.
 *
 * A stale-chunk rejection reaches BOTH bootRecovery (which reloads to the new build) and this
 * boundary's global handlers. While that reload is in flight the boundary must stay silent —
 * users reported the flash as "the update crashed the app". Once bootRecovery has stood down
 * (second failure in one session), the modal is the right answer, and its Reload goes through
 * `reloadToLatest`, because a plain reload would be re-served the same dead build by the
 * service worker's precache.
 */
import { openDB } from 'idb'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'solid-js'

let inFlight = false
const reloadToLatest = vi.fn(async (): Promise<'reloading' | 'offline'> => 'reloading')
/** What the browser says, for both the cause check and the connection check. */
let online = true
/** What the origin answers for the failed file: a status, or nothing at all. */
let fileAnswer: number | 'no-answer' = 404
/** Whether the origin answers the connection check. */
let originAnswers = true
const navigate = vi.fn()

let host: HTMLDivElement
let dispose: (() => void) | undefined

async function mount(children: () => JSX.Element = () => <div data-testid="app-content" />) {
  vi.resetModules()
  vi.doMock('@pwa-kit', async (importOriginal) => ({
    ...((await importOriginal()) as object),
    reloadToLatest,
  }))
  vi.doMock('../../core/bootRecovery', async (importOriginal) => {
    const real = (await importOriginal()) as object
    return { ...real, isChunkRecoveryInFlight: () => inFlight }
  })
  const connectivity = await import('../../core/connectivity')
  connectivity.__setConnectivityForTest({
    online: () => online,
    probe: async () => Promise.resolve(online && originAnswers),
  })
  const cause = await import('../../core/crashCause')
  cause.__setCrashCauseSeamsForTest({
    online: () => online,
    head: async () =>
      fileAnswer === 'no-answer'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(new Response(null, { status: fileAnswer })),
  })
  const { ErrorBoundary, __setCrashNavigationForTest } = await import('../ErrorBoundary')
  __setCrashNavigationForTest(navigate)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <ErrorBoundary>{children()}</ErrorBoundary>, host)
  return connectivity
}

/** Let the cause check and the connection checks settle. */
async function settle() {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0))
}

const button = (label: string | RegExp) =>
  [...document.querySelectorAll('button')].find((b) =>
    typeof label === 'string' ? b.textContent === label : label.test(b.textContent ?? '')
  )
const crashText = () => document.querySelector('[data-test-id="crash-modal"]')?.textContent ?? ''

function rejectWith(message: string) {
  const event = new Event('unhandledrejection') as Event & { reason: Error }
  event.reason = new Error(message)
  window.dispatchEvent(event)
}

const modal = () => document.body.textContent?.includes('Something went wrong') || false
const updateModal = () => document.body.textContent?.includes('Update available') || false

beforeEach(() => {
  inFlight = false
  online = true
  fileAnswer = 404
  originAnswers = true
  reloadToLatest.mockReset()
  reloadToLatest.mockResolvedValue('reloading')
  navigate.mockReset()
  sessionStorage.clear()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.useRealTimers()
  vi.doUnmock('@pwa-kit')
  vi.doUnmock('../../core/bootRecovery')
  vi.resetModules()
})

describe('stale-chunk rejections', () => {
  it('stays silent while bootRecovery is already reloading', async () => {
    inFlight = true
    await mount()

    rejectWith('Failed to fetch dynamically imported module: /assets/Page-abc.js')

    expect(modal()).toBe(false)
    expect(updateModal()).toBe(false)
  })

  it('shows the update modal once recovery has stood down', async () => {
    inFlight = false
    await mount()

    rejectWith('Failed to fetch dynamically imported module: /assets/Page-abc.js')
    await settle()

    expect(updateModal()).toBe(true)
  })

  it('reloads through reloadToLatest, never a plain location.reload', async () => {
    await mount()
    rejectWith('Failed to fetch dynamically imported module: /assets/Page-abc.js')
    await settle()

    const reload = button('Reload')
    expect(reload).toBeDefined()
    reload!.click()
    await settle()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })
})

// ── what the screen says, by cause ─────────────────────────────────────────────────────────────

/**
 * Seen on an iPhone offline on 18 Dec 2026: "Update available. A new version came out and part of
 * the app failed to load." over a stylesheet that failed only because there was no connection.
 */
describe('a part that did not load, by cause', () => {
  const cssFailure =
    'Unable to preload CSS for https://dev.example.test/assets/WidgetBoundary-C-L85IF3.css'

  it('says offline, not a new version, and offers nothing that clears or erases', async () => {
    online = false
    await mount()

    rejectWith(cssFailure)
    await settle()

    expect(crashText()).toContain("You're offline")
    expect(crashText()).toContain("isn't on this device yet")
    expect(crashText()).not.toContain('new version')
    expect(crashText()).not.toContain('Update available')
    expect(button('Clear cache & reload')).toBeUndefined()
    expect(button('Clear local storage & reload')).toBeUndefined()
    expect(button('Clear IndexedDB & reload')).toBeUndefined()
    expect(button('Dismiss & continue')).toBeDefined()
  })

  it("says Token Circles can't be reached when online but the file gets no answer", async () => {
    fileAnswer = 'no-answer'
    originAnswers = false
    await mount()

    rejectWith(cssFailure)
    await settle()

    expect(crashText()).toContain("Can't reach Token Circles")
    expect(crashText()).not.toContain('new version')
    expect(button('Clear cache & reload')).toBeUndefined()
  })

  it('says a new version came out when the file is gone from the server', async () => {
    fileAnswer = 404
    await mount()

    rejectWith(cssFailure)
    await settle()

    expect(crashText()).toContain('Update available')
    expect(crashText()).toContain('A new version came out')
    expect(button('Clear cache & reload')).toBeDefined()
  })

  it('says it did not load, without blaming an update, when the file is there after all', async () => {
    fileAnswer = 200
    await mount()

    rejectWith(cssFailure)
    await settle()

    expect(crashText()).toContain("Part of Token Circles didn't load")
    expect(crashText()).not.toContain('new version')
    expect(button('Reload')).toBeDefined()
  })

  it('keeps the bug wording for a crash that is not a part failing to load', async () => {
    online = false
    await mount()

    rejectWith('Cannot read properties of undefined')
    await settle()

    expect(crashText()).toContain('Something went wrong')
    expect(button('Reload app')).toBeDefined()
  })
})

// ── what the buttons do ────────────────────────────────────────────────────────────────────────

describe('recovering from a part that did not load offline', () => {
  const jsFailure =
    'Failed to fetch dynamically imported module: https://dev.example.test/assets/Page-abc.js'

  it('reloads by itself once the connection is back', async () => {
    online = false
    await mount()
    rejectWith(jsFailure)
    await settle()
    expect(reloadToLatest).not.toHaveBeenCalled()

    online = true
    window.dispatchEvent(new Event('online'))
    await settle()

    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('waits for the connection when Reload is tapped offline, and says so', async () => {
    // It already reloaded by itself once this minute, so only the tap can.
    sessionStorage.setItem('tc-reconnect-reload', String(Date.now()))
    online = false
    await mount()
    rejectWith(jsFailure)
    await settle()

    button('Reload')!.click()
    await settle()

    expect(reloadToLatest).not.toHaveBeenCalled()
    expect(button('Waiting for a connection…')).toBeDefined()
    expect(document.querySelector('[data-test-id="crash-status"]')!.textContent).toContain(
      "It reloads by itself once you're back online."
    )

    online = true
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
  })

  it('reloads by itself at most once a minute, so a file the server cannot send never loops', async () => {
    sessionStorage.setItem('tc-reconnect-reload', String(Date.now()))
    online = false
    await mount()
    rejectWith(jsFailure)
    await settle()

    online = true
    window.dispatchEvent(new Event('online'))
    await settle()

    expect(reloadToLatest).not.toHaveBeenCalled()
    expect(button('Reload')).toBeDefined()
  })

  it('waits for the connection when the reload finds nothing to load from', async () => {
    // A bug, offline, in a browser with no worker to reload from: the kit reloads nothing.
    reloadToLatest.mockResolvedValueOnce('offline')
    originAnswers = false
    await mount()
    rejectWith('Cannot read properties of undefined')
    await settle()

    button('Reload app')!.click()
    await settle()

    expect(button('Waiting for a connection…')).toBeDefined()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)

    originAnswers = true
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(reloadToLatest).toHaveBeenCalledTimes(2)
  })
})

describe('every button does something you can see', () => {
  const jsFailure =
    'Failed to fetch dynamically imported module: https://dev.example.test/assets/Page-abc.js'

  it('says Reloading at once, and says so when the page stays where it is', async () => {
    await mount()
    rejectWith(jsFailure)
    await settle()
    vi.useFakeTimers()

    button('Reload')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(button('Reloading…')).toBeDefined()

    await vi.advanceTimersByTimeAsync(10_000)
    expect(document.querySelector('[data-test-id="crash-status"]')!.textContent).toContain(
      "Token Circles didn't reload. Close it and open it again."
    )
    // And the button works again: no flag left set for good.
    button('Reload')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(reloadToLatest).toHaveBeenCalledTimes(2)
  })

  it('clears the cache within seconds, even when the browser never answers, then navigates fresh', async () => {
    const real = Object.getOwnPropertyDescriptor(window.navigator, 'serviceWorker')
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations: () => new Promise(() => undefined) },
    })
    try {
      await mount()
      rejectWith(jsFailure)
      await settle()
      vi.useFakeTimers()

      button('Clear cache & reload')!.click()
      await vi.advanceTimersByTimeAsync(0)
      expect(button('Clearing…')).toBeDefined()

      await vi.advanceTimersByTimeAsync(3_500)
      expect(navigate).toHaveBeenCalledTimes(1)
      expect(String(navigate.mock.calls[0]?.[0])).toMatch(/[?&]pwa-fresh=/)
    } finally {
      if (real) Object.defineProperty(window.navigator, 'serviceWorker', real)
      else Reflect.deleteProperty(window.navigator, 'serviceWorker')
    }
  })

  it('does not clear the cache offline, where it is the only copy of the app', async () => {
    fileAnswer = 404
    await mount()
    rejectWith('Cannot read properties of undefined')
    await settle()
    online = false

    button('Clear cache & reload')!.click()
    await settle()

    expect(navigate).not.toHaveBeenCalled()
    expect(button('Waiting for a connection…')).toBeDefined()
  })

  it.each([
    ['Clear cache & reload', { storage: true, database: true }],
    ['Clear local storage & reload', { storage: false, database: true }],
    ['Clear IndexedDB & reload', { storage: true, database: false }],
  ])('erases what it names and nothing else: %s', async (label, left) => {
    localStorage.setItem('k', 'v')
    ;(await openDB('kept', 1)).close()
    await mount()
    rejectWith('Cannot read properties of undefined')
    await settle()

    button(label)!.click()
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledTimes(1)
    })
    await settle()
    const databases = await window.indexedDB.databases()
    expect({
      storage: localStorage.getItem('k') === 'v',
      database: databases.some(({ name }) => name === 'kept'),
    }).toEqual(left)
  })

  it('erases local storage and then navigates fresh, rather than reload', async () => {
    await mount()
    rejectWith('Cannot read properties of undefined')
    await settle()
    localStorage.setItem('k', 'v')

    button('Clear local storage & reload')!.click()

    expect(localStorage.getItem('k')).toBeNull()
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('draws the app again on Dismiss after a render error', async () => {
    let fail = true
    const Child = () => {
      if (fail) throw new Error('Cannot read properties of undefined')
      return <div data-test-id="drawn-again" />
    }
    await mount(() => <Child />)
    await settle()
    expect(crashText()).toContain('Something went wrong')

    fail = false
    button('Dismiss & continue')!.click()
    await settle()

    expect(document.querySelector('[data-test-id="crash-modal"]')).toBeNull()
    expect(document.querySelector('[data-test-id="drawn-again"]')).not.toBeNull()
  })
})

describe('genuine crashes', () => {
  it('still escalates a non-chunk rejection to the crash modal', async () => {
    inFlight = true // even mid-recovery, an unrelated fatal error must surface
    await mount()

    rejectWith('Cannot read properties of undefined')

    expect(modal()).toBe(true)
  })

  it('keeps the error text behind Details', async () => {
    await mount()
    rejectWith("Cannot read properties of undefined (reading 'sample')")

    expect(modal()).toBe(true)
    expect(document.body.textContent).toContain('The app hit a problem on this screen.')
    expect(document.body.textContent).not.toContain('Cannot read properties')
    expect(document.querySelector('[data-test-id="crash-details"]')).toBeNull()

    document.querySelector<HTMLButtonElement>('[data-test-id="crash-details-toggle"]')!.click()
    expect(document.querySelector('[data-test-id="crash-details"]')!.textContent).toContain(
      "Cannot read properties of undefined (reading 'sample')"
    )
  })

  it("shows where it happened, with a stack overflow's repeats kept once", async () => {
    await mount()
    const error = new RangeError('Maximum call stack size exceeded.')
    error.stack = [
      'RangeError: Maximum call stack size exceeded.',
      ...Array<string>(400).fill('    at loop (https://app.test/assets/index-abc.js:1:10)'),
      '    at start (https://app.test/assets/index-abc.js:2:5)',
    ].join('\n')
    const event = new Event('unhandledrejection') as Event & { reason: Error }
    event.reason = error
    window.dispatchEvent(event)

    document.querySelector<HTMLButtonElement>('[data-test-id="crash-details-toggle"]')!.click()
    const details = document.querySelector('[data-test-id="crash-details"]')!.textContent ?? ''
    expect(details).toContain('Stack:')
    expect(details.split('at loop (').length - 1).toBe(1)
    expect(details).toContain('at start (https://app.test/assets/index-abc.js:2:5)')
  })
})

describe('failed requests', () => {
  // A request that failed is not the app crashing: the widget or page that made it shows its own
  // failure. Before, a refused read that nothing caught raised this modal over the whole app.
  it('never raise the crash modal for a refusal', async () => {
    await mount()
    const { ApiError } = await import('../../core/apiError')
    const event = new Event('unhandledrejection') as Event & { reason: unknown }
    event.reason = new ApiError(
      403,
      'Summary-only household profiles only expose aggregate totals and charts, not individual records'
    )
    window.dispatchEvent(event)

    expect(modal()).toBe(false)
    expect(document.body.textContent).not.toContain('Summary-only')
  })

  it('never raise it for a load that timed out', async () => {
    await mount()
    const { LoadTimeoutError } = await import('../../core/loadFailure')
    const event = new Event('unhandledrejection') as Event & { reason: unknown }
    event.reason = new LoadTimeoutError()
    window.dispatchEvent(event)

    expect(modal()).toBe(false)
  })
})

describe('crash modal theming and issue link', () => {
  it('uses real theme tokens (--card-bg, --bg-secondary, --border-dialog, --on-primary) and never undefined --bg-card/--bg-body', async () => {
    await mount()
    rejectWith('Cannot read properties of undefined')

    const card = document.querySelector<HTMLElement>('[data-test-id="crash-modal"]')
    expect(card).not.toBeNull()
    const cardStyle = card!.getAttribute('style') ?? ''
    expect(cardStyle).toContain('--card-bg')
    expect(cardStyle).toContain('--border-dialog')
    expect(cardStyle).toContain('--text-primary')
    expect(cardStyle).not.toContain('--bg-card')

    document.querySelector<HTMLButtonElement>('[data-test-id="crash-details-toggle"]')!.click()
    const details = document.querySelector<HTMLElement>('[data-test-id="crash-details"]')
    expect(details).not.toBeNull()
    expect(details!.tagName).toBe('PRE')
    const detailsStyle = details!.getAttribute('style') ?? ''
    expect(detailsStyle).toContain('--bg-secondary')
    expect(detailsStyle).not.toContain('--bg-body')

    const reloadBtn = [...card!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Reload app'
    )
    expect(reloadBtn).toBeDefined()
    const reloadStyle = reloadBtn!.getAttribute('style') ?? ''
    expect(reloadStyle).toContain('--primary')
    expect(reloadStyle).toContain('--on-primary')
    expect(reloadStyle).toContain('min-height: 44px')

    // Check full serialized HTML has no references to nonexistent tokens.
    expect(card!.outerHTML).not.toContain('--bg-card')
    expect(card!.outerHTML).not.toContain('--bg-body')
  })

  it('links bug reports to Komediruzecki/token-circles', async () => {
    await mount()
    rejectWith('Cannot read properties of undefined')

    const link = document.querySelector<HTMLAnchorElement>('[data-test-id="crash-modal"] a')
    expect(link).not.toBeNull()
    expect(link!.getAttribute('href')).toBe(
      'https://github.com/Komediruzecki/token-circles/issues/new'
    )
    expect(link!.getAttribute('href')).not.toContain('finance-manager')
  })
})
