/**
 * The Dashboard's Upcoming card says when each bill falls due next.
 *
 * It said "Due {date} • Due in {daysUntil(date)}", and daysUntil already said "Due in", so a bill
 * read "Due in Due in 12 days". The date was due_date, the first one the bill was saved with, which
 * never moves: in October a bill first due in August read "Due Aug 20, 2026 • Due in 49 days
 * overdue". Both runtimes answer next_due_date (shared/billSchedule.ts); the redesigned
 * Dashboard's Upcoming card (features/dashboardRedesign) says that one, soonest first.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'

const upcomingBills = [
  {
    id: 1,
    name: 'Power',
    amount: 60,
    due_date: '2026-08-20',
    next_due_date: '2026-10-20',
    days_until: 12,
    frequency: 'monthly',
  },
  {
    id: 2,
    name: 'Rent',
    amount: 900,
    due_date: '2026-09-08',
    next_due_date: '2026-10-08',
    days_until: 0,
    frequency: 'monthly',
  },
]

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const empty = async () => []
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => {
      const path = url.split('?')[0]
      if (path === '/api/analytics/daily-heatmap') return { dates: {} }
      if (path === '/api/budgets/alerts') return { alerts: [] }
      return []
    }),
    apiHouseholdGet: vi.fn(empty),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(
      {
        getDashboard: async () => ({
          totalIncome: 0,
          totalExpenses: 0,
          balance: 0,
          incomeByCategory: [],
          expenseByCategory: [],
          recentTransactions: [],
          upcomingBills,
        }),
        getDashboardCharts: async () => ({
          byCategory: [],
          monthly: [],
          cashFlow: [],
          currency: 'EUR',
        }),
        getNetWorth: async () => ({ totalNetWorth: 0, timeline: [] }),
      } as Record<string, unknown>,
      { get: (target, name: string) => target[name] ?? empty }
    ),
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 8, 12))
  __resetDataVersionsForTest()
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
  setPeriod({ mode: 'month', year: 2026, month: 9 })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  history.replaceState(null, '', '#')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The Upcoming card, by its heading. */
const upcoming = () =>
  [...host.querySelectorAll('section')].find(
    (s) => s.querySelector('h2')?.textContent?.trim() === 'Upcoming'
  )

describe("the Dashboard's Upcoming card", () => {
  it('says when each bill falls due next, once, soonest first', async () => {
    setPage('dashboard')
    const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
    dispose = render(() => <Dashboard />, host)

    await vi.waitFor(() => {
      expect(upcoming()?.textContent).toContain('20 Oct 2026 · Due in 12 days')
    })
    const card = upcoming()!
    expect(card.textContent).toContain('8 Oct 2026 · Due today')
    expect(card.textContent).not.toContain('Due in Due in')
    expect(card.textContent).not.toContain('20 Aug')
    expect(card.textContent!.indexOf('Rent')).toBeLessThan(card.textContent!.indexOf('Power'))
  })
})
