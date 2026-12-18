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
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let inFlight = false
const reloadToLatest = vi.fn(async () => undefined)

let host: HTMLDivElement
let dispose: (() => void) | undefined

async function mount() {
  vi.resetModules()
  vi.doMock('@pwa-kit', () => ({ reloadToLatest }))
  vi.doMock('../../core/bootRecovery', async (importOriginal) => {
    const real = (await importOriginal()) as object
    return { ...real, isChunkRecoveryInFlight: () => inFlight }
  })
  const { ErrorBoundary } = await import('../ErrorBoundary')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <ErrorBoundary>
        <div data-testid="app-content" />
      </ErrorBoundary>
    ),
    host
  )
}

function rejectWith(message: string) {
  const event = new Event('unhandledrejection') as Event & { reason: Error }
  event.reason = new Error(message)
  window.dispatchEvent(event)
}

const modal = () => document.body.textContent?.includes('Something went wrong') || false
const updateModal = () => document.body.textContent?.includes('Update available') || false

beforeEach(() => {
  inFlight = false
  reloadToLatest.mockClear()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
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

    expect(updateModal()).toBe(true)
  })

  it('reloads through reloadToLatest, never a plain location.reload', async () => {
    await mount()
    rejectWith('Failed to fetch dynamically imported module: /assets/Page-abc.js')

    const reload = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Reload')
    expect(reload).toBeDefined()
    reload!.click()
    expect(reloadToLatest).toHaveBeenCalledTimes(1)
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
      (b) => b.textContent === 'Reload App'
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
