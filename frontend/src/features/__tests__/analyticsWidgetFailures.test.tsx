/**
 * Analytics always renders, whichever of its reads fails (cloud).
 *
 * Its year summary read was one Promise.all, and the page read it at the top: one failed request
 * replaced the whole page with the page-level error. One of those requests, the transaction
 * summary, was never used, and on a profile shared as totals only it is refused, so Analytics
 * failed there every time. Now each card sits in its own WidgetBoundary, and only the cards built
 * from a failed read show it.
 *
 * This renders the page that ships (features/analyticsRedesign/AnalyticsRedesign.tsx): a KPI strip
 * above three tabs (Overview, Trends, Flow & Heatmap). The real client runs against a stubbed
 * Worker. Each read fails in turn, in each way a request can fail: the page renders, the cards
 * built from that read show their own failure on every tab, and every other card shows its data.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { formatAxisAmount } from '../../components/charts'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { __setWidgetTimeoutForTest } from '../../core/loadFailure'
import { setPeriod } from '../../core/periodStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { FAILURE_MODES, KIND_FOR, RAW_TEXTS, urlOf, workerFetch } from './dashboardFixtures'
import type { Profile } from '../../types/models'
import type { FailureMode } from './dashboardFixtures'

// Last year: every day of it is in the past, so the heatmap draws each one.
const YEAR = new Date().getFullYear() - 1
const DAY = `${YEAR}-09-03`

function analyticsAnswer(path: string, _query: URLSearchParams): unknown {
  switch (path) {
    case '/api/stats/monthly':
      return [
        { month: `${YEAR}-08`, income: 4000, expense: 1500 },
        { month: `${YEAR}-09`, income: 4500, expense: 1200 },
      ]
    case '/api/analytics/category-trends':
      return {
        labels: ['Aug', 'Sep'],
        datasets: [{ category: 'Sample Groceries', data: [500, 400] }],
      }
    case '/api/analytics/cash-flow':
      return {
        income: 8500,
        expense: 2700,
        incomeCategories: [{ name: 'Sample Salary', amount: 8500 }],
        expenseCategories: [{ name: 'Sample Groceries', amount: 2700 }],
      }
    case '/api/analytics/daily-heatmap':
      return { dates: { [DAY]: 40 } }
    case '/api/analytics/distinct-years':
      return { years: [YEAR] }
    default:
      return []
  }
}

type Tab = 'overview' | 'trends' | 'flow'

/** Each card on the page: the tab it sits on, and what it shows once its data is in. */
const CARDS: Record<string, { tab: Tab; probe: string }> = {
  // Income for the year: 4,000 + 4,500.
  'analytics-overview': { tab: 'overview', probe: '8,500' },
  // Kept for the year: 8,500 - 2,700.
  'analytics-monthly': { tab: 'overview', probe: '5,800' },
  'analytics-by-category': { tab: 'overview', probe: 'Sample Groceries' },
  // The day's cell names its amount.
  'analytics-heatmap': { tab: 'overview', probe: '40.00' },
  // September kept 3,300.
  'analytics-net-kept': { tab: 'trends', probe: `Sep ${YEAR}: ${formatAxisAmount(3300)}` },
  // Q3 kept 5,800 of 8,500.
  'analytics-qrate': { tab: 'trends', probe: '68.2%' },
  'analytics-quarters': { tab: 'trends', probe: '8,500' },
  'analytics-flow': { tab: 'flow', probe: 'Sample Salary' },
  'analytics-flow-heatmap': { tab: 'flow', probe: '40.00' },
}

/** One read on the page, and the cards built from it. */
interface AnalyticsRead {
  name: string
  path: string
  query?: string
  cards: string[]
}

const READS: AnalyticsRead[] = [
  {
    name: '/api/stats/monthly',
    path: '/api/stats/monthly',
    cards: [
      'analytics-overview',
      'analytics-monthly',
      'analytics-net-kept',
      'analytics-qrate',
      'analytics-quarters',
    ],
  },
  {
    name: 'the spending by category (/api/analytics/category-trends?type=expense)',
    path: '/api/analytics/category-trends',
    query: '?type=expense',
    cards: ['analytics-by-category'],
  },
  {
    // The cash flow's own read: sources and categories with the totals they add up to.
    name: '/api/analytics/cash-flow',
    path: '/api/analytics/cash-flow',
    cards: ['analytics-flow'],
  },
  {
    name: '/api/analytics/daily-heatmap',
    path: '/api/analytics/daily-heatmap',
    cards: ['analytics-heatmap', 'analytics-flow-heatmap'],
  },
  // Fall back quietly: the year picker keeps this year, the tag filter offers All tags.
  { name: '/api/analytics/distinct-years', path: '/api/analytics/distinct-years', cards: [] },
  { name: '/api/tags', path: '/api/tags', cards: [] },
]

let failing: { read: AnalyticsRead; mode: FailureMode } | null = null
let host: HTMLDivElement
let dispose: (() => void) | undefined
let fetchSpy: ReturnType<typeof vi.fn>

const flush = () => new Promise((r) => setTimeout(r, 0))

async function settle() {
  for (let i = 0; i < 8; i++) await flush()
  await new Promise((r) => setTimeout(r, 60))
  for (let i = 0; i < 8; i++) await flush()
}

beforeAll(async () => {
  await import('../analyticsRedesign/AnalyticsRedesign')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  __setWidgetTimeoutForTest(30)
  failing = null
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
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
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
  )
  fetchSpy = vi.fn(workerFetch(() => failing, analyticsAnswer))
  vi.stubGlobal('fetch', fetchSpy)
  setPeriod({ mode: 'year', year: YEAR, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  __setWidgetTimeoutForTest(null)
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function mountAnalytics() {
  setPage('analytics')
  const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
  dispose = render(() => <Analytics />, host)
  await settle()
}

async function openTab(tab: Tab) {
  host.querySelector<HTMLButtonElement>(`[data-test-id="analytics-tab-${tab}"]`)!.click()
  await settle()
}

const card = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

/** What a card says, aloud and on screen: its text and the names of its chart marks. */
function said(el: HTMLElement): string {
  const names = [...el.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label'))
  return `${el.textContent ?? ''} ${names.join(' ')}`
}

function expectPageRendered() {
  expect(host.querySelector('[data-test-id="analytics-header"]')).not.toBeNull()
  expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
  expect(host.querySelector('[data-test-id="analytics-empty"]')).toBeNull()
  for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
}

function expectShowsData(id: string) {
  expect(card(id), `${id} is on the page`).not.toBeNull()
  expect(card(id)!.querySelector('[data-widget-failure]'), `${id} keeps its data`).toBeNull()
  expect(said(card(id)!), id).toContain(CARDS[id]!.probe)
}

/** Each tab in turn: every card on it shows its data, or the failure of the read it is built from. */
async function expectEveryTab(failed: string[], kind?: string) {
  for (const tab of ['overview', 'trends', 'flow'] as const) {
    if (tab !== 'overview') await openTab(tab)
    expectPageRendered()
    for (const [id, { tab: on }] of Object.entries(CARDS)) {
      if (on !== tab) continue
      if (!failed.includes(id)) {
        expectShowsData(id)
        continue
      }
      const failure = card(id)?.querySelector<HTMLElement>('[data-widget-failure]')
      expect(failure, `${id} shows its failure`).toBeTruthy()
      expect(failure!.dataset.widgetFailure, id).toBe(kind)
    }
  }
}

describe('Analytics when an answer lacks what a card draws', () => {
  it('fails the cash flow card alone when its lists are missing', async () => {
    fetchSpy.mockImplementation(
      workerFetch(
        () => null,
        (path, query) =>
          path === '/api/analytics/cash-flow'
            ? { income: 8500, expense: 2700 }
            : analyticsAnswer(path, query)
      )
    )
    await mountAnalytics()
    await expectEveryTab(['analytics-flow'], 'broken')
  })
})

describe('Analytics when nothing fails', () => {
  it('shows every card with its data, on every tab', async () => {
    await mountAnalytics()
    await expectEveryTab([])
  })

  it('never asks for the transaction summary, which it does not use', async () => {
    await mountAnalytics()
    const urls = fetchSpy.mock.calls.map(([input]) => String(input))
    expect(urls.some((u) => u.includes('/api/analytics/category-trends'))).toBe(true)
    expect(urls.some((u) => u.includes('/api/transactions/summary'))).toBe(false)
  })
})

describe.each(READS)('Analytics when $name fails', (read) => {
  it.each(FAILURE_MODES)('(%s) the page renders and only its cards show it', async (mode) => {
    failing = { read, mode }
    await mountAnalytics()
    await expectEveryTab(read.cards, KIND_FOR[mode])
  })
})

describe('Analytics on a profile shared as totals only', () => {
  const profile = (fields: { id: number; name: string; visibility?: string; is_owner: boolean }) =>
    ({ created_at: '2026-01-01T00:00:00.000Z', ...fields }) as unknown as Profile
  const OWN = profile({ id: 1, name: 'Sam Sample', is_owner: true })
  const SHARED = profile({
    id: 2,
    name: 'Robin Sample',
    visibility: 'household_summary',
    is_owner: false,
  })

  /** Clicks the day on the Overview heatmap, and waits for its dialog. */
  async function openTheDay(): Promise<HTMLElement> {
    const cell = card('analytics-heatmap')!.querySelector<HTMLButtonElement>(`[data-date="${DAY}"]`)
    expect(cell, `no cell for ${DAY}`).not.toBeNull()
    cell!.click()
    await settle()
    const dialog = host.querySelector<HTMLElement>('[data-test-id="analytics-day-modal"]')
    expect(dialog, 'the day opened no dialog').not.toBeNull()
    return dialog!
  }

  const transactionReads = () =>
    fetchSpy.mock.calls.filter(([input]) => urlOf(input).pathname === '/api/transactions').length

  it('shows its totals and charts on every tab', async () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    await mountAnalytics()
    await expectEveryTab([])
  })

  it('says why in a heatmap day, instead of claiming the day was empty', async () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    await mountAnalytics()

    const dialog = await openTheDay()
    const note = dialog.querySelector('[data-widget-note="totals-only"]')
    expect(note, 'the day says nothing about totals only').not.toBeNull()
    expect(note!.textContent).toContain(SHARED_PROFILE.totalsOnly)
    // Said once: no second note under it in other words.
    expect(dialog.querySelector('[data-test-id="analytics-day-note"]')).toBeNull()
    expect(dialog.textContent).not.toContain('No expense entries recorded')
    // Nothing offers the single transactions the profile does not share.
    expect(dialog.textContent).not.toContain('Open in Transactions')
    expect(transactionReads()).toBe(0)
  })

  it('says why when the Worker refuses a day before the profile list says totals only', async () => {
    // The profile list can land after the page: the day's read is refused as totals only.
    setProfiles([OWN])
    setCurrentProfile(OWN)
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = urlOf(input)
      if (url.pathname === '/api/transactions') {
        return new Response(
          JSON.stringify({ error: HOUSEHOLD_ACCESS.summaryOnly, code: SUMMARY_ONLY }),
          {
            status: 403,
            headers: { 'content-type': 'application/json' },
          }
        )
      }
      return new Response(JSON.stringify(analyticsAnswer(url.pathname, url.searchParams)), {
        headers: { 'content-type': 'application/json' },
      })
    })
    await mountAnalytics()

    const dialog = await openTheDay()
    expect(transactionReads()).toBe(1)
    const note = dialog.querySelector('[data-test-id="analytics-day-note"]')
    expect(note?.textContent).toBe(SHARED_PROFILE.totalsOnly)
    expect(dialog.textContent).not.toContain('No expense entries recorded')
    for (const raw of RAW_TEXTS) expect(dialog.textContent).not.toContain(raw)
  })
})
