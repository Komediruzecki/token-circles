/**
 * The Dashboard always renders, whichever of its reads fails and however it fails (cloud).
 *
 * One read used to take the whole page with it. /api/dashboard failing left "Failed to load data"
 * where every card should be, and a refusal on a profile shared as totals only replaced the page
 * with the raw API sentence and a Reload button. Each widget now sits in its own WidgetBoundary.
 *
 * Nothing between the page and the network is mocked here: the real typed client and raw helpers,
 * the real apiFetch, against a stubbed Worker. Each read the page makes fails in turn, in each way
 * a request can fail. The page must render, the widgets built from that read must show their own
 * failure in plain words (and Try again where it can help), and every other widget must show its
 * data. The local-first twin is dashboardWidgetFailures.local.test.tsx.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { ALL_WIDGET_IDS, WIDGET_STORAGE_KEY } from '../../core/dashboardWidgets'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { __setWidgetTimeoutForTest } from '../../core/loadFailure'
import { setPeriod } from '../../core/periodStore'
import {
  DASHBOARD_READS,
  DATA_PROBES,
  FAILURE_MODES,
  KIND_FOR,
  RAW_TEXTS,
  RETRY_FOR,
  workerFetch,
} from './dashboardFixtures'
import type { DashboardRead, FailureMode } from './dashboardFixtures'

// The circles' store (Your next step, the savings gauge) reads on its own and catches its own
// failures (guidanceStore.test.ts). Left out, so every read here is a widget's.
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let failing: { read: DashboardRead; mode: FailureMode } | null = null
let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

async function settle(ms = 0) {
  for (let i = 0; i < 6; i++) await flush()
  if (ms > 0) await new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 6; i++) await flush()
}

beforeAll(async () => {
  await import('../Dashboard')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  __setWidgetTimeoutForTest(30)
  failing = null
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify({ visibleWidgets: ALL_WIDGET_IDS }))
  localStorage.setItem('dashboard_showMore', '1')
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
  // jsdom has none; the cash-flow chart sizes itself with one.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal('fetch', vi.fn(workerFetch(() => failing)))
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  __setWidgetTimeoutForTest(null)
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function mountDashboard() {
  setPage('dashboard')
  const { default: Dashboard } = await import('../Dashboard')
  dispose = render(() => <Dashboard />, host)
  // Long enough for the 30 ms timeout of a read that never answers.
  await settle(60)
}

const boundary = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

/** The page itself: header and deck, and no page-wide failure or skeleton in their place. */
function expectPageRendered() {
  expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
  expect(host.querySelector('[data-test-id="dashboard-overview-deck"]')).not.toBeNull()
  expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
  expect(host.textContent).not.toContain('Failed to load data')
}

function expectNoRawText() {
  for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
}

describe('every widget renders when nothing fails', () => {
  it('shows every widget with its data and no failure', async () => {
    await mountDashboard()
    expectPageRendered()
    for (const [id, probe] of Object.entries(DATA_PROBES)) {
      const box = boundary(id)
      expect(box, id).not.toBeNull()
      expect(box!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(box!.textContent, id).toContain(probe)
    }
  })
})

describe.each(DASHBOARD_READS)('when $name fails', (read) => {
  it.each(FAILURE_MODES)('(%s) the page renders and only its widgets show it', async (mode) => {
    failing = { read, mode }
    await mountDashboard()

    expectPageRendered()
    expectNoRawText()

    for (const id of read.widgets) {
      const failure = boundary(id)?.querySelector<HTMLElement>('[data-widget-failure]')
      expect(failure, `${id} shows its failure`).toBeTruthy()
      expect(failure!.dataset.widgetFailure, id).toBe(KIND_FOR[mode])
      expect(failure!.querySelector(`[data-test-id="widget-retry-${id}"]`) !== null, id).toBe(
        RETRY_FOR[mode]
      )
    }
    for (const [id, probe] of Object.entries(DATA_PROBES)) {
      if (read.widgets.includes(id)) continue
      const box = boundary(id)
      expect(box, id).not.toBeNull()
      expect(box!.querySelector('[data-widget-failure]'), `${id} keeps its data`).toBeNull()
      expect(box!.textContent, id).toContain(probe)
    }
  })
})

describe('Try again', () => {
  it('loads a failed widget again and shows its data once the read holds', async () => {
    failing = { read: DASHBOARD_READS.find((r) => r.name === '/api/recurring')!, mode: '500' }
    await mountDashboard()
    expect(boundary('recurring-insights')!.querySelector('[data-widget-failure]')).not.toBeNull()

    failing = null
    host
      .querySelector<HTMLButtonElement>('[data-test-id="widget-retry-recurring-insights"]')!
      .click()
    await settle()

    expect(boundary('recurring-insights')!.querySelector('[data-widget-failure]')).toBeNull()
    expect(boundary('recurring-insights')!.textContent).toContain('Sample Gym Pass')
  })

  it('brings back every widget built from /api/dashboard from one of them', async () => {
    failing = { read: DASHBOARD_READS[0], mode: 'network down' }
    await mountDashboard()
    expect(boundary('metrics')!.querySelector('[data-widget-failure]')).not.toBeNull()

    failing = null
    host.querySelector<HTMLButtonElement>('[data-test-id="widget-retry-metrics"]')!.click()
    await settle()

    for (const id of DASHBOARD_READS[0].widgets) {
      expect(boundary(id)!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(boundary(id)!.textContent, id).toContain(DATA_PROBES[id])
    }
  })
})
