/**
 * The Dashboard always renders, whichever of its reads fails and however it fails (cloud).
 *
 * One read used to take the whole page with it. /api/dashboard failing left "Failed to load data"
 * where every card should be, and a refusal on a profile shared as totals only replaced the page
 * with the raw API sentence and a Reload button. On the redesigned Dashboard
 * (features/dashboardRedesign) each card carries its own error state (DashboardCard: "Could not
 * load this." with Try again).
 *
 * Nothing between the page and the network is mocked here: the real typed client and raw helpers,
 * the real apiFetch, against a stubbed Worker. Each read a preset makes fails in turn, in each way
 * a request can fail. The page must render, the card built from that read must say it could not
 * load in plain words, with none of the raw answer on screen, and every other card on the preset
 * must show its data. The local-first twin is dashboardWidgetFailures.local.test.tsx.
 *
 * A card whose read failed says so with Try again, rather than an empty state: before, Where it
 * went, Upcoming and Recent entries told a person they had no entries or bills when /api/dashboard
 * had failed, and the Overview hero, the Wealth net worth card and the Subscriptions cards did the
 * same when their own read failed alone.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { __setWidgetTimeoutForTest } from '../../core/loadFailure'
import { setPeriod } from '../../core/periodStore'
import {
  answerFor,
  failingAnswer,
  FAILURE_MODES,
  isRead,
  RAW_TEXTS,
  urlOf,
} from './dashboardFixtures'
import type { FailureMode } from './dashboardFixtures'

// The circles' store (Your next step, the savings gauge) reads on its own and catches its own
// failures (guidanceStore.test.ts). Left out, so every read here is a card's.
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

type Focus = 'overview' | 'spending' | 'subscriptions' | 'wealth'

/** Answers for the reads the redesigned presets make that the shared fixtures leave empty. */
function answer(path: string, query: URLSearchParams): unknown {
  switch (path) {
    case '/api/budgets/summary':
      return [
        { id: 1, category_id: 2, category_name: 'Sample Groceries', amount: 2000, spent: 400 },
      ]
    case '/api/bills':
      return [
        {
          id: 5,
          name: 'Sample Water Bill',
          amount: 30,
          due_date: '2026-09-20',
          category_id: null,
          recurring: 1,
          last_paid_date: null,
          next_due_date: '2026-09-20',
          profile_id: 1,
          frequency: 'monthly',
          is_active: 1,
        },
      ]
    case '/api/accounts':
      return [
        {
          id: 7,
          name: 'Sample Current',
          type: 'checking',
          currency: 'EUR',
          balance: 3087.25,
          profile_id: 1,
        },
      ]
    default:
      return answerFor(path, query)
  }
}

/** What a card shows once its data is in: text, or an element only data draws. */
type Probe = { text: string } | { selector: string }

/**
 * Every card checked on each preset, by its `data-test-id` or, for a card without one, its
 * heading, and what it shows of its data.
 */
const PROBES: Record<Focus, Record<string, Probe>> = {
  overview: {
    'dashboard-metrics': { text: '4,321.50' },
    'Where it went': { text: 'Sample Groceries' },
    Upcoming: { text: 'Sample Water Bill' },
    'dashboard-transactions': { text: 'Corner Shop Sample' },
    'dashboard-charts': { selector: '[data-test-id="overview-hero-bars"]' },
    'dashboard-year-grid': { selector: '[data-test-id="dashboard-year-heatgrid"]' },
  },
  spending: {
    'spending-budget-orbit': { text: 'left in your' },
    'spending-by-category': { text: 'Sample Groceries' },
    'spending-pace': { selector: '[data-test-id="spending-pace-chart"]' },
    'spending-month-calendar': { selector: '[data-test-id="spending-month-heatgrid"]' },
    'spending-entries': { text: 'Corner Shop Sample' },
  },
  subscriptions: {
    'subs-next-30-days': { text: 'Sample Gym Pass' },
    'subs-list': { text: 'Sample Water Bill' },
  },
  wealth: {
    'wealth-networth-card': { selector: '[data-test-id="wealth-networth-line"]' },
    'wealth-accounts-card': { text: 'Sample Current' },
    'wealth-holdings-card': { text: 'ZZQX' },
  },
}

interface Scenario {
  name: string
  focus: Focus
  /** The reads that fail together. */
  reads: { path: string; query?: string }[]
  /** The cards built from those reads, each of which must say it could not load. */
  failed: string[]
}

const SCENARIOS: Scenario[] = [
  {
    name: '/api/dashboard',
    focus: 'overview',
    reads: [{ path: '/api/dashboard' }],
    failed: ['dashboard-metrics', 'Where it went', 'Upcoming', 'dashboard-transactions'],
  },
  {
    name: '/api/dashboard/charts and /api/dashboard/net-worth (Overview)',
    focus: 'overview',
    reads: [{ path: '/api/dashboard/charts' }, { path: '/api/dashboard/net-worth' }],
    failed: ['dashboard-charts'],
  },
  {
    name: '/api/dashboard/charts and /api/dashboard/net-worth (Wealth)',
    focus: 'wealth',
    reads: [{ path: '/api/dashboard/charts' }, { path: '/api/dashboard/net-worth' }],
    failed: ['wealth-networth-card'],
  },
  {
    name: '/api/dashboard/charts alone (Overview)',
    focus: 'overview',
    reads: [{ path: '/api/dashboard/charts' }],
    failed: ['dashboard-charts'],
  },
  {
    name: '/api/dashboard/net-worth alone (Wealth)',
    focus: 'wealth',
    reads: [{ path: '/api/dashboard/net-worth' }],
    failed: ['wealth-networth-card'],
  },
  {
    name: '/api/analytics/daily-heatmap',
    focus: 'overview',
    reads: [{ path: '/api/analytics/daily-heatmap' }],
    failed: ['dashboard-year-grid'],
  },
  // Spending draws By category and Expense entries from /api/dashboard, and the pace chart and
  // month calendar from the daily heatmap: each pair says so when its own read failed.
  {
    name: '/api/dashboard on Spending',
    focus: 'spending',
    reads: [{ path: '/api/dashboard' }],
    failed: ['spending-by-category', 'spending-entries'],
  },
  {
    name: '/api/analytics/daily-heatmap on Spending',
    focus: 'spending',
    reads: [{ path: '/api/analytics/daily-heatmap' }],
    failed: ['spending-pace', 'spending-month-calendar'],
  },
  {
    name: '/api/budgets/summary',
    focus: 'spending',
    reads: [{ path: '/api/budgets/summary' }],
    failed: ['spending-budget-orbit'],
  },
  {
    name: '/api/bills and /api/recurring',
    focus: 'subscriptions',
    reads: [{ path: '/api/bills' }, { path: '/api/recurring' }],
    failed: ['subs-next-30-days', 'subs-every-month', 'subs-list'],
  },
  {
    name: '/api/accounts',
    focus: 'wealth',
    reads: [{ path: '/api/accounts' }],
    failed: ['wealth-accounts-card'],
  },
  {
    name: '/api/portfolio/holdings',
    focus: 'wealth',
    reads: [{ path: '/api/portfolio/holdings' }],
    failed: ['wealth-holdings-card'],
  },
  // The tag filter in the Views panel: a failed read leaves the filter empty and fails no card.
  { name: '/api/tags', focus: 'overview', reads: [{ path: '/api/tags' }], failed: [] },
]

/** Failures where Try again can help. */
const RETRYABLE: FailureMode[] = ['500', 'network down', 'timeout', 'malformed JSON']

let failing: { reads: Scenario['reads']; mode: FailureMode } | null = null
let host: HTMLDivElement
let dispose: (() => void) | undefined

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

async function worker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (failing && failing.reads.some((read) => isRead(url, read))) return failingAnswer(failing.mode)
  return json(answer(url.pathname, url.searchParams))
}

const flush = () => new Promise((r) => setTimeout(r, 0))

async function settle(ms = 0) {
  for (let i = 0; i < 6; i++) await flush()
  if (ms > 0) await new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 6; i++) await flush()
}

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  // September 2026, the month the fixtures' bills and recurring charges fall in.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 10, 12))
  __resetDataVersionsForTest()
  __setWidgetTimeoutForTest(30)
  failing = null
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  __setWidgetTimeoutForTest(null)
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function mountDashboard(focus: Focus) {
  localStorage.setItem('dashboard_focus', focus)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  // Long enough for the 30 ms timeout of a read that never answers.
  await settle(60)
}

/** A card, by its `data-test-id` or, for one without, by its heading. */
const card = (id: string) =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`) ??
  [...host.querySelectorAll<HTMLElement>('section')].find(
    (s) => s.querySelector('h2')?.textContent?.trim() === id
  ) ??
  null
const failureIn = (id: string) => card(id)?.querySelector<HTMLElement>('[role="alert"]') ?? null

/** The page itself: the header, and no page-wide failure in place of the cards. */
function expectPageRendered() {
  expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
  expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
  expect(host.textContent).not.toContain('Failed to load data')
}

function expectNoRawText() {
  for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
}

function expectShowsData(id: string, probe: Probe) {
  const box = card(id)
  expect(box, id).not.toBeNull()
  expect(failureIn(id), `${id} keeps its data`).toBeNull()
  if ('text' in probe) expect(box!.textContent, id).toContain(probe.text)
  else expect(box!.querySelector(probe.selector), id).not.toBeNull()
}

describe('every card renders when nothing fails', () => {
  it.each(Object.keys(PROBES) as Focus[])('shows every %s card with its data', async (focus) => {
    await mountDashboard(focus)
    expectPageRendered()
    for (const [id, probe] of Object.entries(PROBES[focus])) expectShowsData(id, probe)
  })
})

describe.each(SCENARIOS)('when $name fails', (scenario) => {
  it.each(FAILURE_MODES)('(%s) the page renders and only its card says so', async (mode) => {
    failing = { reads: scenario.reads, mode }
    await mountDashboard(scenario.focus)

    expectPageRendered()
    expectNoRawText()

    for (const id of scenario.failed) {
      const failure = failureIn(id)
      expect(failure, `${id} says it could not load`).not.toBeNull()
      expect(failure!.textContent, id).toContain('Could not load this.')
      // No answer at all is the connection, and the card says so rather than that it broke.
      if (mode === 'network down') {
        expect(failure!.textContent, id).toContain("Couldn't reach Token Circles.")
      }
      if (RETRYABLE.includes(mode)) {
        const retry = [...failure!.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Try again'
        )
        expect(retry, `${id} offers Try again`).toBeTruthy()
      }
    }
    for (const [id, probe] of Object.entries(PROBES[scenario.focus])) {
      if (scenario.failed.includes(id)) continue
      expectShowsData(id, probe)
    }
  })
})

const tryAgainIn = (id: string) =>
  [...(failureIn(id)?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === 'Try again'
  )!

describe('Try again', () => {
  it('loads a failed card again and shows its data once the read holds', async () => {
    failing = { reads: [{ path: '/api/portfolio/holdings' }], mode: '500' }
    await mountDashboard('wealth')
    expect(failureIn('wealth-holdings-card')).not.toBeNull()

    failing = null
    tryAgainIn('wealth-holdings-card').click()
    await settle()

    expectShowsData('wealth-holdings-card', PROBES.wealth['wealth-holdings-card'])
  })

  it.each([
    ['/api/dashboard', ['spending-by-category', 'spending-entries']],
    ['/api/analytics/daily-heatmap', ['spending-pace', 'spending-month-calendar']],
  ] as const)(
    'brings the Spending cards built from %s back once the read holds',
    async (path, ids) => {
      failing = { reads: [{ path }], mode: 'network down' }
      await mountDashboard('spending')
      for (const id of ids) expect(failureIn(id), id).not.toBeNull()

      failing = null
      tryAgainIn(ids[0]).click()
      await settle()

      for (const id of ids) expectShowsData(id, PROBES.spending[id])
    }
  )

  it('brings the Summary back from /api/dashboard once the read holds', async () => {
    failing = { reads: [{ path: '/api/dashboard' }], mode: 'network down' }
    await mountDashboard('overview')
    expect(failureIn('dashboard-metrics')).not.toBeNull()

    failing = null
    tryAgainIn('dashboard-metrics').click()
    await settle()

    expectShowsData('dashboard-metrics', PROBES.overview['dashboard-metrics'])
    for (const id of ['Where it went', 'Upcoming', 'dashboard-transactions']) {
      expectShowsData(id, PROBES.overview[id])
    }
  })
  it.each([
    { focus: 'overview', reads: [{ path: '/api/dashboard' }], id: 'dashboard-transactions' },
    { focus: 'overview', reads: [{ path: '/api/dashboard/charts' }], id: 'dashboard-charts' },
    { focus: 'wealth', reads: [{ path: '/api/dashboard/net-worth' }], id: 'wealth-networth-card' },
    {
      focus: 'subscriptions',
      reads: [{ path: '/api/bills' }, { path: '/api/recurring' }],
      id: 'subs-list',
    },
  ] as const)('reads $id again from its own Try again', async ({ focus, reads, id }) => {
    failing = { reads: [...reads], mode: '500' }
    await mountDashboard(focus)
    expect(failureIn(id)).not.toBeNull()

    failing = null
    tryAgainIn(id).click()
    await settle()

    expectShowsData(id, PROBES[focus][id])
  })
})
