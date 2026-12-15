/**
 * The Dashboard of a profile shared as totals only.
 *
 * maff's report: opening a profile another member shares as "summary only", the Dashboard was
 * replaced by a full-page "Page Error" with the raw API sentence ("ApiError: Summary-only household
 * profiles only expose aggregate totals and charts, not individual records") and a Reload button.
 * The Dashboard is read only already; what the owner keeps back is single records.
 *
 * Here the real client runs against a stubbed Worker that answers as it does for such a profile:
 * totals and charts in full, an empty list of recent transactions and bills, budget totals with no
 * single budget, and a refusal for every single-record read. The page renders, every widget built
 * from totals shows them, and each widget made of single records shows a short note in its place.
 * (Local-first has no households: a local profile is always its person's own.)
 */
import { ErrorBoundary } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUMMARY_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { ALL_WIDGET_IDS, WIDGET_STORAGE_KEY } from '../../core/dashboardWidgets'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { TOTALS_ONLY_REASON } from '../../core/loadFailure'
import { setPeriod } from '../../core/periodStore'
import { answerFor, RAW_TEXTS, urlOf } from './dashboardFixtures'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const profile = (fields: { id: number; name: string; visibility?: string; is_owner: boolean }) =>
  ({ created_at: '2026-01-01T00:00:00.000Z', ...fields }) as unknown as Profile
const OWN = profile({ id: 1, name: 'Sam Sample', is_owner: true })
const SHARED = profile({
  id: 2,
  name: 'Robin Sample',
  visibility: 'household_summary',
  is_owner: false,
})

/** The single-record reads the Worker refuses on such a profile. */
const REFUSED = ['/api/portfolio/holdings', '/api/recurring', '/api/tags', '/api/transactions']

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function totalsOnlyWorker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (REFUSED.includes(url.pathname)) {
    return Promise.resolve(json({ error: SUMMARY_ONLY_REFUSAL }, 403))
  }
  if (url.pathname === '/api/budgets/alerts') {
    return Promise.resolve(json({ alerts: [], totals: { budget: 400, spent: 120 } }))
  }
  if (url.pathname === '/api/dashboard') {
    const totals = answerFor('/api/dashboard', url.searchParams) as Record<string, unknown>
    return Promise.resolve(json({ ...totals, recentTransactions: [], upcomingBills: [] }))
  }
  return Promise.resolve(json(answerFor(url.pathname, url.searchParams)))
}

/** The widgets made of single records, each a note on this profile. */
const NOTED = [
  'savings-gauge',
  'deck-portfolio',
  'deck-transactions',
  'recent-transactions',
  'upcoming-bills',
  'budget-alerts',
  'recurring-insights',
]

/** The widgets built from totals, and what each shows of them. */
const FROM_TOTALS: Record<string, string> = {
  metrics: '4,321.50',
  'deck-sankey': 'Cash flow',
  'deck-heatmap': 'Spending heatmap',
  'deck-radar': '30%',
  'deck-trends': 'Trends',
  'category-chart': 'Spending by Category',
  'income-vs-expenses': 'Income vs Expenses',
  'chart-net-worth': 'Net Worth Over Time',
  'chart-cash-flow': 'Cash Flow (12 Months)',
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
let fetchSpy: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await import('../Dashboard')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  fetchSpy = vi.fn(totalsOnlyWorker)
  vi.stubGlobal('fetch', fetchSpy)
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  setProfiles([OWN, SHARED])
  setCurrentProfile(SHARED)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function mountDashboard() {
  setPage('dashboard')
  const { default: Dashboard } = await import('../Dashboard')
  // The App's page boundary stands around the page: whatever escapes the widgets lands there.
  dispose = render(
    () => (
      <ErrorBoundary fallback={<p data-test-id="escaped-the-widgets">The page gave way</p>}>
        <Dashboard />
      </ErrorBoundary>
    ),
    host
  )
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

const boundary = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

describe('the Dashboard of a profile shared as totals only', () => {
  it('renders, with no page error and none of the API sentence', async () => {
    await mountDashboard()
    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-overview-deck"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
    expect(host.querySelector('[data-test-id="escaped-the-widgets"]')).toBeNull()
    for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
    expect(host.querySelector('[data-widget-failure]')).toBeNull()
  })

  it.each(Object.entries(FROM_TOTALS))('shows the totals in %s', async (id, shown) => {
    await mountDashboard()
    expect(boundary(id), id).not.toBeNull()
    expect(boundary(id)!.querySelector('[data-widget-failure]'), id).toBeNull()
    expect(boundary(id)!.querySelector('[data-widget-note]'), id).toBeNull()
    expect(boundary(id)!.textContent, id).toContain(shown)
  })

  it.each(NOTED)('puts a note in place of %s, saying why', async (id) => {
    await mountDashboard()
    const note = boundary(id)!.querySelector('[data-widget-note="totals-only"]')
    expect(note, `${id} shows the note`).not.toBeNull()
    expect(note!.textContent).toContain(TOTALS_ONLY_REASON)
  })

  it('does not ask for the single records the notes stand for', async () => {
    await mountDashboard()
    const urls = fetchSpy.mock.calls.map(([input]) => urlOf(input))
    expect(urls.some((u) => u.pathname === '/api/recurring')).toBe(false)
    expect(urls.some((u) => u.search.includes('threshold=80'))).toBe(false)
  })

  it('hides the badge rail and streak nudges on a totals-only profile', async () => {
    await mountDashboard()
    expect(host.querySelector('[data-test-id="badge-rail"]')).toBeNull()
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Your first badge lands after three entries in a month.')
  })

  it('puts the notes in place once the profile list says the profile is shared', async () => {
    // The profile list can land after the widgets have asked for records: the refusals they got
    // before it must not stay on the page as failures.
    setCurrentProfile({ ...SHARED, visibility: undefined, is_owner: undefined } as Profile)
    await mountDashboard()
    expect(boundary('deck-portfolio')!.querySelector('[data-widget-failure]')).not.toBeNull()

    setCurrentProfile(SHARED)
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
    expect(host.querySelector('[data-widget-failure]')).toBeNull()
    for (const id of NOTED) {
      expect(boundary(id)!.querySelector('[data-widget-note="totals-only"]'), id).not.toBeNull()
    }
  })

  it('shows the person their own Dashboard again after a switch', async () => {
    await mountDashboard()
    // The person's own profile: the Worker answers every read of it.
    fetchSpy.mockImplementation((input: RequestInfo | URL) => {
      const url = urlOf(input)
      return Promise.resolve(json(answerFor(url.pathname, url.searchParams)))
    })
    setCurrentProfile(OWN)
    const { bumpProfileVersion } = await import('../../core/appStore')
    bumpProfileVersion()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-widget-note]')).toBeNull()
      expect(boundary('recent-transactions')!.textContent).toContain('Corner Shop Sample')
      expect(boundary('recurring-insights')!.textContent).toContain('Sample Gym Pass')
    })
  })
})
