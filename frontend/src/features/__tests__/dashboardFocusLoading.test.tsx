/**
 * What the Dashboard's focus views say while a read is on its way, when part of one fails, and when
 * answers land out of order (review of #894, B2 and C1).
 *
 * Since the views' reads stopped suspending the page (core/answered.ts), the cards draw at once.
 * Some header sentences were worked out from the answer still missing, and said there was nothing:
 * "Set a budget", "No recurring charges due". A card now says it is loading until its read
 * answers, an empty state follows only an answer that was empty, and no such sentence stands above
 * a failure. The Subscriptions view reads bills and recurring charges, and one failing read used to
 * read as none: it says which half is missing now. An older refresh's answer landing after a newer
 * one's no longer puts the older figures back. And a failed tag-list read keeps the tag the address
 * asked for.
 *
 * Every name and amount here is invented (dashboardFixtures.ts).
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { answerFor, urlOf } from './dashboardFixtures'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let hanging = new Set<string>()
let failing = new Set<string>()
/** The tag each /api/dashboard read was asked for, in order. */
let dashboardTagIds: Array<string | null> = []

async function worker(input: RequestInfo | URL): Promise<Response> {
  const url = urlOf(input)
  if (url.pathname === '/api/dashboard') dashboardTagIds.push(url.searchParams.get('tagId'))
  if (hanging.has(url.pathname)) return new Promise<Response>(() => {})
  if (failing.has(url.pathname)) return json({ error: 'Service unavailable' }, 503)
  if (url.pathname === '/api/budgets/summary') {
    return json([
      {
        category_id: 2,
        category_name: 'Sample Groceries',
        amount: 400,
        effective_budget: 400,
        spent: 120,
      },
    ])
  }
  if (url.pathname === '/api/bills') {
    return json([
      {
        id: 5,
        name: 'Sample Water Bill',
        amount: 30,
        due_day: 20,
        frequency: 'monthly',
        is_active: 1,
        type: 'bill',
      },
    ])
  }
  return json(answerFor(url.pathname, url.searchParams))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

function setUp(focus: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 8, 10, 12))
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('dashboard_focus', focus)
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
}

beforeEach(() => {
  hanging = new Set()
  failing = new Set()
  dashboardTagIds = []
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
const say = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? '(absent)'

describe('Spending, with the heatmap and budget reads still on their way', () => {
  it('does not say there is no budget while it is still loading the budgets', async () => {
    setUp('spending')
    hanging = new Set(['/api/analytics/daily-heatmap', '/api/budgets/summary'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('spending-pace')).not.toBeNull()
        expect(byTestId('spending-entries')?.textContent).toContain('Corner Shop Sample')
      },
      { timeout: 3000 }
    )
    // Each card waiting on a read says it is loading, and none says there is nothing.
    expect(byTestId('spending-budget-orbit')?.dataset.loading).toBe('true')
    expect(byTestId('spending-pace')?.dataset.loading).toBe('true')
    expect(say('spending-budget-orbit')).not.toContain('Set a budget to see what is left')
    expect(say('spending-pace')).not.toContain('No expenses recorded')
    expect(byTestId('spending-set-budget-link')).toBeNull()
  })
})

describe('Subscriptions, with the bills and recurring reads still on their way', () => {
  it('does not say nothing is due while it is still loading what is due', async () => {
    setUp('subscriptions')
    hanging = new Set(['/api/bills', '/api/recurring'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('subs-next-30-days')).not.toBeNull()
      },
      { timeout: 3000 }
    )
    expect(byTestId('subs-next-30-days')?.dataset.loading).toBe('true')
    expect(say('subs-next-30-days')).not.toContain('No recurring charges due')
  })
})

describe('a tag-filtered Dashboard whose tag list read fails', () => {
  it('keeps the tag filter the address asked for', async () => {
    setUp('overview')
    history.replaceState(null, '', '#dashboard?tag=4')
    failing = new Set(['/api/tags'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
      },
      { timeout: 3000 }
    )
    await new Promise((r) => setTimeout(r, 300))
    expect(window.location.hash).toContain('tag=4')
    // Every read went out filtered by that tag: none fell back to the whole Dashboard.
    expect(dashboardTagIds.length).toBeGreaterThan(0)
    expect(dashboardTagIds.every((id) => id === '4')).toBe(true)
  })
})

describe('Subscriptions, with one of its two reads failing', () => {
  it('shows what the other brought and says which half is missing, not that there is none', async () => {
    setUp('subscriptions')
    failing = new Set(['/api/bills'])
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('subs-partial')).not.toBeNull()
      },
      { timeout: 3000 }
    )
    expect(say('subs-partial')).toContain(
      "Your bills didn't load, so this shows your recurring charges only."
    )
    expect(say('subs-next-30-days')).not.toContain('No recurring charges due')
    expect(byTestId('subs-partial')?.querySelector('button')?.textContent).toBe('Try again')
  })
})

describe('two refreshes whose answers land out of order', () => {
  it('keeps the newer figures on screen', async () => {
    setUp('overview')
    await mount()
    await vi.waitFor(
      () => {
        expect(byTestId('dashboard-metrics')?.textContent).toContain('4,321.50')
      },
      { timeout: 3000 }
    )
    // The next read answers late with older figures; the one after it answers at once.
    let lateAnswer: (response: Response) => void = () => {}
    let calls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = urlOf(input)
        if (url.pathname === '/api/dashboard') {
          calls += 1
          const base = answerFor(url.pathname, url.searchParams) as Record<string, unknown>
          if (calls === 1) {
            return new Promise<Response>((resolve) => {
              lateAnswer = resolve
            })
          }
          return json({ ...base, totalIncome: 5555.5 })
        }
        return worker(input)
      })
    )
    const { invalidateEntity } = await import('../../core/dataVersions')
    invalidateEntity('dashboard')
    await new Promise((r) => setTimeout(r, 20))
    invalidateEntity('dashboard')
    await vi.waitFor(() => {
      expect(byTestId('dashboard-metrics')?.textContent).toContain('5,555.50')
    })
    const base = answerFor('/api/dashboard', new URLSearchParams()) as Record<string, unknown>
    lateAnswer(json({ ...base, totalIncome: 1111.5 }))
    await new Promise((r) => setTimeout(r, 50))
    expect(byTestId('dashboard-metrics')?.textContent).toContain('5,555.50')
    expect(byTestId('dashboard-metrics')?.textContent).not.toContain('1,111.50')
  })
})
