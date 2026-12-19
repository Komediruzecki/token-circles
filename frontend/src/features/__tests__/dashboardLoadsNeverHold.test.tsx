/**
 * No single read holds the whole Dashboard, and a refresh that fails keeps what was on screen.
 *
 * Each card has its own loading state, its own "still loading" note and its own failure with Try
 * again (DashboardCard). But the page read its tag list and its spending heatmap in a way that
 * suspended the page: until both answered, the page's Suspense showed "Loading..." in place of every
 * card. The tag list had no deadline at all, so a tag read that never answered kept the Dashboard
 * on "Loading..." for good, which is what a phone on a stalled connection showed. Now those reads
 * suspend nothing: the cards draw at once and each says its own state.
 *
 * And a refresh that failed put "Could not load this." where figures that had loaded were: on a
 * flaky connection the page emptied itself on every reconnect. Now the figures stay, under a slim
 * notice that the refresh failed, with Try again.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { answerFor, urlOf } from './dashboardFixtures'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Paths whose read never answers, and paths that answer 503. */
let hanging = new Set<string>()
let failing = new Set<string>()

async function worker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (hanging.has(url.pathname)) return new Promise<Response>(() => {})
  if (failing.has(url.pathname)) return json({ error: 'Service unavailable' }, 503)
  return json(answerFor(url.pathname, url.searchParams))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 10, 12))
  __resetDataVersionsForTest()
  hanging = new Set()
  failing = new Set()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('dashboard_focus', 'overview')
  history.replaceState(null, '', '#dashboard')
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal('fetch', vi.fn(worker))
  setPeriod({ mode: 'month', year: 2026, month: 8 })
  setPage('dashboard')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The Dashboard inside a Suspense, as App's page host draws it. */
async function mount() {
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(
    () => (
      <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
        <Dashboard />
      </Suspense>
    ),
    host
  )
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('a read that never answers', () => {
  it('(the tag list) holds nothing: the page draws its cards at once', async () => {
    hanging = new Set(['/api/tags'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('dashboard-header')).not.toBeNull()
      },
      { timeout: 1500 }
    )
    expect(byTestId('page-loader')).toBeNull()
    await vi.waitFor(() => {
      expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
    })
  })

  it('(the spending heatmap) holds only its own card, which says it is loading', async () => {
    hanging = new Set(['/api/analytics/daily-heatmap'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('dashboard-header')).not.toBeNull()
      },
      { timeout: 1500 }
    )
    expect(byTestId('page-loader')).toBeNull()
    expect(byTestId('dashboard-year-grid')?.dataset.loading).toBe('true')
  })
})

describe('a refresh that fails', () => {
  it('keeps the figures that loaded, says the refresh failed, and Try again refreshes', async () => {
    await mount()
    await vi.waitFor(() => {
      expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
    })

    failing = new Set(['/api/dashboard'])
    invalidateEntity('dashboard')
    await vi.waitFor(() => {
      expect(byTestId('dashboard-refresh-notice')).not.toBeNull()
    })
    const notice = byTestId('dashboard-refresh-notice')!
    expect(notice.textContent).toContain("Couldn't refresh.")
    expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
    expect(byTestId('dashboard-metrics')?.querySelector('[role="alert"]')).toBeNull()

    failing = new Set()
    notice.querySelector('button')!.click()
    await vi.waitFor(() => {
      expect(byTestId('dashboard-refresh-notice')).toBeNull()
    })
    expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
  })
})
