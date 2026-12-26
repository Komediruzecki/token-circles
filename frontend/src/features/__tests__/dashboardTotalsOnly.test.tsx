/**
 * The Dashboard of a profile shared as totals only.
 *
 * maff's report: opening a profile another member shares as "summary only", the Dashboard was
 * replaced by a full-page "Page Error" with the raw API sentence ("ApiError: Summary-only household
 * profiles only expose aggregate totals and charts, not individual records") and a Reload button.
 * The Dashboard is read only already; what the owner keeps back is single records.
 *
 * Here the real client runs against a stubbed Worker that answers as it does for such a profile:
 * totals and charts in full, an empty list of recent transactions and bills, and a refusal for
 * every single-record read. The redesigned Dashboard (features/dashboardRedesign) renders, every
 * card built from totals shows them, and each card made of single records shows a short note in
 * its place, on every preset. (Local-first has no households: a local profile is always its
 * person's own.)
 *
 * Spending's Expense entries card is one of them: it used to say "No expenses recorded" there,
 * because the list it counts is always empty on such a profile. And the profile list can land
 * after the cards have asked for records: a refusal that came back before it must give way to the
 * note once it says the profile is shared, rather than stay on the page as a failure.
 */
import { ErrorBoundary } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { answerFor, RAW_TEXTS, urlOf } from './dashboardFixtures'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

type Focus = 'overview' | 'spending' | 'subscriptions' | 'wealth' | 'progress'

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
const REFUSED = [
  '/api/portfolio/holdings',
  '/api/recurring',
  '/api/bills',
  '/api/accounts',
  '/api/tags',
  '/api/transactions',
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function totalsOnlyWorker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (REFUSED.includes(url.pathname)) {
    return Promise.resolve(json({ error: HOUSEHOLD_ACCESS.summaryOnly, code: SUMMARY_ONLY }, 403))
  }
  if (url.pathname === '/api/dashboard') {
    const totals = answerFor('/api/dashboard', url.searchParams) as Record<string, unknown>
    return Promise.resolve(json({ ...totals, recentTransactions: [], upcomingBills: [] }))
  }
  return Promise.resolve(json(answerFor(url.pathname, url.searchParams)))
}

/** The person's own profile: the Worker answers every read of it. */
function ownWorker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (url.pathname === '/api/accounts') {
    return Promise.resolve(
      json([
        {
          id: 7,
          name: 'Sample Current',
          type: 'checking',
          currency: 'EUR',
          balance: 3087.25,
          profile_id: 1,
        },
      ])
    )
  }
  return Promise.resolve(json(answerFor(url.pathname, url.searchParams)))
}

/** The cards made of single records on each preset, each a note on this profile. */
const NOTED: Record<Focus, string[]> = {
  overview: ['upcoming-bills', 'recent-transactions'],
  spending: ['budget-alerts'],
  subscriptions: ['recurring-insights'],
  wealth: ['accounts', 'portfolio'],
  progress: ['progress'],
}

/** The cards built from totals on each preset, by `data-test-id`, and what each shows of them. */
const FROM_TOTALS: Partial<Record<Focus, Record<string, { text: string } | { selector: string }>>> =
  {
    overview: {
      'dashboard-metrics': { text: '4,321.50' },
      'dashboard-charts': { selector: '[data-test-id="overview-hero-bars"]' },
      'dashboard-overview-deck': { text: 'Sample Groceries' },
      'dashboard-year-grid': { selector: '[data-test-id="dashboard-year-heatgrid"]' },
    },
    spending: {
      'spending-pace': { selector: '[data-test-id="spending-pace-chart"]' },
      'spending-month-calendar': { selector: '[data-test-id="spending-month-heatgrid"]' },
    },
    wealth: {
      'wealth-networth-card': { selector: '[data-test-id="wealth-networth-line"]' },
    },
  }

let host: HTMLDivElement
let dispose: (() => void) | undefined
let fetchSpy: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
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
  fetchSpy = vi.fn(totalsOnlyWorker)
  vi.stubGlobal('fetch', fetchSpy)
  setPeriod({ mode: 'month', year: 2026, month: 8 })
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
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

async function mountDashboard(focus: Focus) {
  localStorage.setItem('dashboard_focus', focus)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  // The App's page boundary stands around the page: whatever escapes the cards lands there.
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

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const notes = (id: string) => host.querySelectorAll(`[data-test-id="widget-totals-only-${id}"]`)

const FOCUSES = Object.keys(NOTED) as Focus[]

describe('the Dashboard of a profile shared as totals only', () => {
  it.each(FOCUSES)('renders %s, with no page error, failure or API sentence', async (focus) => {
    await mountDashboard(focus)
    expect(byTestId('dashboard-header')).not.toBeNull()
    expect(byTestId('page-failure')).toBeNull()
    expect(byTestId('escaped-the-widgets')).toBeNull()
    for (const raw of RAW_TEXTS) expect(host.textContent).not.toContain(raw)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it.each(
    Object.entries(FROM_TOTALS).flatMap(([focus, cards]) =>
      Object.entries(cards).map(([id, shown]) => ({ focus: focus as Focus, id, shown }))
    )
  )('shows the totals in $id ($focus)', async ({ focus, id, shown }) => {
    await mountDashboard(focus)
    const box = byTestId(id)
    expect(box, id).not.toBeNull()
    expect(box!.querySelector('[role="alert"]'), id).toBeNull()
    if ('text' in shown) expect(box!.textContent, id).toContain(shown.text)
    else expect(box!.querySelector(shown.selector), id).not.toBeNull()
  })

  it.each(FOCUSES.flatMap((focus) => NOTED[focus].map((id) => ({ focus, id }))))(
    'puts a note in place of $id ($focus), saying why',
    async ({ focus, id }) => {
      await mountDashboard(focus)
      const found = notes(id)
      expect(found.length, `${id} shows the note`).toBeGreaterThan(0)
      for (const note of found) expect(note.textContent).toContain(SHARED_PROFILE.totalsOnly)
    }
  )

  it.each(FOCUSES)(
    'does not ask for the single records the notes stand for (%s)',
    async (focus) => {
      await mountDashboard(focus)
      const urls = fetchSpy.mock.calls.map(([input]) => urlOf(input as RequestInfo))
      for (const path of [
        '/api/recurring',
        '/api/bills',
        '/api/accounts',
        '/api/portfolio/holdings',
        '/api/budgets/summary',
      ]) {
        expect(
          urls.some((u) => u.pathname === path),
          path
        ).toBe(false)
      }
      expect(urls.some((u) => u.search.includes('threshold=80'))).toBe(false)
    }
  )

  it('puts the note in place of Expense entries on Spending', async () => {
    await mountDashboard('spending')
    const entries = byTestId('spending-entries')!
    expect(entries.textContent).not.toContain('No expenses recorded')
    expect(notes('recent-transactions').length, entries.textContent ?? '').toBeGreaterThan(0)
  })

  it.each([
    { focus: 'wealth', refused: 'wealth-holdings-card' },
    { focus: 'subscriptions', refused: 'subs-list' },
  ] as const)(
    'puts the notes in place once the profile list says the profile is shared ($focus)',
    async ({ focus, refused }) => {
      // The profile list can land after the cards have asked for records: the refusals they got
      // before it must not stay on the page as failures.
      setCurrentProfile({ ...SHARED, visibility: undefined, is_owner: undefined } as Profile)
      await mountDashboard(focus)
      expect(byTestId(refused)!.querySelector('[role="alert"]')).not.toBeNull()

      setCurrentProfile(SHARED)
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
      const failed = host.querySelector('[role="alert"]')?.closest('section')?.textContent
      expect(failed ?? null).toBeNull()
      for (const id of NOTED[focus]) expect(notes(id).length, id).toBeGreaterThan(0)
    }
  )

  it('hides the badge rail, the streak nudges and Your next step on Overview', async () => {
    await mountDashboard('overview')
    expect(byTestId('badge-rail')).toBeNull()
    expect(host.textContent).not.toContain('Start a streak')
    expect(host.textContent).not.toContain('Your first badge lands after three entries in a month.')
    expect(byTestId('next-step-card')).toBeNull()
  })

  it('shows the person their own Dashboard again after a switch', async () => {
    await mountDashboard('overview')
    fetchSpy.mockImplementation(ownWorker)
    setCurrentProfile(OWN)
    bumpProfileVersion()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-widget-note]')).toBeNull()
      expect(byTestId('dashboard-transactions')!.textContent).toContain('Corner Shop Sample')
      expect(host.textContent).toContain('Sample Water Bill')
    })
  })

  it('shows their own accounts and holdings on Wealth after a switch', async () => {
    await mountDashboard('wealth')
    fetchSpy.mockImplementation(ownWorker)
    setCurrentProfile(OWN)
    bumpProfileVersion()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-widget-note]')).toBeNull()
      expect(byTestId('wealth-accounts-card')!.textContent).toContain('Sample Current')
      expect(byTestId('wealth-holdings-card')!.textContent).toContain('ZZQX')
    })
  })
})
