/**
 * Analytics always renders, whichever of its reads fails (cloud).
 *
 * Its year summary read was one Promise.all, and the page read it at the top: one failed request
 * replaced the whole page with the page-level error. One of those requests, the transaction
 * summary, was never used, and on a profile shared as totals only it is refused, so Analytics
 * failed there every time. Now each section sits in its own WidgetBoundary and the summary asks
 * for aggregates only.
 *
 * The real client runs against a stubbed Worker. Each read fails in turn, in each way a request
 * can fail: the page renders, the sections built from that read show their own failure, and every
 * other section shows its data.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUMMARY_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { __setWidgetTimeoutForTest, TOTALS_ONLY_REASON } from '../../core/loadFailure'
import { setPeriod } from '../../core/periodStore'
import { FAILURE_MODES, KIND_FOR, RAW_TEXTS, urlOf, workerFetch } from './dashboardFixtures'
import type { Profile } from '../../types/models'
import type { FailureMode } from './dashboardFixtures'

const DATASETS = [{ category: 'Sample Groceries', color: '#ef4444', data: [120, 80, 60] }]

function analyticsAnswer(path: string): unknown {
  switch (path) {
    case '/api/analytics/category-trends':
      return { labels: ['Jul', 'Aug', 'Sep'], datasets: DATASETS, numDays: 0 }
    case '/api/stats/monthly':
      return [
        { month: '2026-08', income: 4000, expense: 1500 },
        { month: '2026-09', income: 4321.5, expense: 1234.25 },
      ]
    case '/api/dashboard/summary':
      return {}
    case '/api/analytics/daily-heatmap':
      return { dates: { '2026-09-03': 40 } }
    case '/api/analytics/sankey':
      return {
        nodes: [
          { name: 'Income', category: 'income' },
          { name: 'Sample Groceries', category: 'expense' },
        ],
        links: [{ source: 'Income', target: 'Sample Groceries', value: 120 }],
        hasBudgets: true,
      }
    case '/api/analytics/weeks':
      return { weeks: [] }
    case '/api/analytics/distinct-years':
      return { years: [2026, 2025], minYear: 2025, maxYear: 2026 }
    default:
      return []
  }
}

/** One read on the page, and the sections built from it. */
interface AnalyticsRead {
  name: string
  path: string
  query?: string
  sections: string[]
}

const SUMMARY_SECTIONS = [
  'analytics-overview',
  'analytics-by-category',
  'analytics-monthly',
  'analytics-savings',
  'analytics-top-categories',
  'analytics-recent',
]

const READS: AnalyticsRead[] = [
  {
    name: 'the year summary trends (/api/analytics/category-trends?type=)',
    path: '/api/analytics/category-trends',
    query: '?type=',
    sections: SUMMARY_SECTIONS,
  },
  {
    name: '/api/stats/monthly',
    path: '/api/stats/monthly',
    sections: [...SUMMARY_SECTIONS, 'analytics-month'],
  },
  {
    name: 'the stacked trends (/api/analytics/category-trends?year=)',
    path: '/api/analytics/category-trends',
    query: '?year=',
    sections: ['analytics-trends'],
  },
  {
    name: '/api/analytics/daily-heatmap',
    path: '/api/analytics/daily-heatmap',
    sections: ['analytics-heatmap'],
  },
  { name: '/api/analytics/sankey', path: '/api/analytics/sankey', sections: ['analytics-flow'] },
  // Fall back quietly: the year pickers keep this year, the dashboard summary drops its scope note.
  { name: '/api/analytics/distinct-years', path: '/api/analytics/distinct-years', sections: [] },
  { name: '/api/dashboard/summary', path: '/api/dashboard/summary', sections: [] },
  { name: '/api/tags', path: '/api/tags', sections: [] },
]

const PROBES: Record<string, string> = {
  'analytics-overview': '8,321.50',
  'analytics-month': 'Target: 20%+',
  'analytics-trends': 'Category Trends',
  'analytics-by-category': 'Spending by Category',
  'analytics-monthly': 'Monthly Income vs Expense',
  'analytics-heatmap': 'Spending Heatmap',
  'analytics-flow': 'Budget Flow Diagram',
  'analytics-savings': 'Savings Rate',
  'analytics-top-categories': 'Top Categories Breakdown',
  'analytics-recent': 'Recent Transactions',
}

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
  await import('../Analytics')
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
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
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
  const { default: Analytics } = await import('../Analytics')
  dispose = render(() => <Analytics />, host)
  await settle()
}

const section = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

function expectPageRendered() {
  expect(host.querySelector('[data-test-id="analytics-header"]')).not.toBeNull()
  expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
  for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
}

describe('Analytics when nothing fails', () => {
  it('shows every section with its data', async () => {
    await mountAnalytics()
    expectPageRendered()
    for (const [id, probe] of Object.entries(PROBES)) {
      expect(section(id), id).not.toBeNull()
      expect(section(id)!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(section(id)!.textContent, id).toContain(probe)
    }
  })

  it('never asks for the transaction summary, which it does not use', async () => {
    await mountAnalytics()
    const urls = fetchSpy.mock.calls.map(([input]) => String(input))
    expect(urls.some((u) => u.includes('/api/transactions/summary'))).toBe(false)
  })
})

describe.each(READS)('Analytics when $name fails', (read) => {
  it.each(FAILURE_MODES)('(%s) the page renders and only its sections show it', async (mode) => {
    failing = { read, mode }
    await mountAnalytics()
    expectPageRendered()

    for (const id of read.sections) {
      const failure = section(id)?.querySelector<HTMLElement>('[data-widget-failure]')
      expect(failure, `${id} shows its failure`).toBeTruthy()
      expect(failure!.dataset.widgetFailure, id).toBe(KIND_FOR[mode])
    }
    for (const [id, probe] of Object.entries(PROBES)) {
      if (read.sections.includes(id)) continue
      expect(section(id), id).not.toBeNull()
      expect(section(id)!.querySelector('[data-widget-failure]'), `${id} keeps its data`).toBeNull()
      expect(section(id)!.textContent, id).toContain(probe)
    }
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

  it('shows its totals and charts, and says why single transactions are not there', async () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    await mountAnalytics()
    expectPageRendered()

    for (const id of Object.keys(PROBES).filter((s) => s !== 'analytics-recent')) {
      expect(section(id)!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(section(id)!.textContent, id).toContain(PROBES[id])
    }
    const note = section('analytics-recent')!.querySelector('[data-widget-note="totals-only"]')
    expect(note).not.toBeNull()
    expect(note!.textContent).toContain(TOTALS_ONLY_REASON)
  })

  it('says why in a heatmap day, instead of claiming the day was empty', async () => {
    setProfiles([OWN, SHARED])
    setCurrentProfile(SHARED)
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = urlOf(input)
      if (url.pathname === '/api/transactions') {
        return new Response(JSON.stringify({ error: SUMMARY_ONLY_REFUSAL }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify(analyticsAnswer(url.pathname)), {
        headers: { 'content-type': 'application/json' },
      })
    })
    await mountAnalytics()

    // d3 loads on the heatmap's first render; the cells appear once it has.
    const day = await vi.waitFor(
      () => {
        const found = [...host.querySelectorAll('rect.cell')].find((el) => {
          const date = (el as unknown as { __data__?: Date }).__data__
          return date?.getFullYear() === 2026 && date.getMonth() === 8 && date.getDate() === 3
        })
        expect(found, 'no cell for 3 September').toBeDefined()
        return found!
      },
      { timeout: 10_000 }
    )
    day.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()

    const note = host.querySelector('[data-test-id="analytics-day-note"]')
    expect(note?.textContent).toBe(TOTALS_ONLY_REASON)
    expect(host.textContent).not.toContain('No expense transactions for this day')
  })
})
