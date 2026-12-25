/**
 * A month that has not started, on the real Dashboard. Without entries the Summary says when it
 * starts and the hero says the month has no entries yet: one sentence each, not the same one twice.
 * With entries dated ahead, both keep their ordinary figures, the hero its ordinary sentence, and
 * neither has a change line (the API sends none for a month that has not started).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as GuidanceModule from '../../../core/guidance'

vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => <div data-test-id="next-step" />,
}))
// The circles are not what these tests look at, and working them out reads on after a test has ended.
vi.mock('../../../core/guidance', async (importOriginal) => ({
  ...(await importOriginal<typeof GuidanceModule>()),
  useGuidance: () => () => null,
}))
vi.mock('../../../components/Dashboard/SavingsGauge', () => ({
  default: () => <div data-test-id="savings-gauge" />,
}))

const mockApiHouseholdGet = vi.fn()
vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
  }
})

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import { setPeriod } from '../../../core/periodStore'
import { localToday, monthPeriod } from '../../../utils/period'
import DashboardRedesign from '../DashboardRedesign'

let dispose: (() => void) | undefined
const today = localToday()
const next = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)
const nextKey = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`
const nextName = next.toLocaleString('en-GB', { month: 'long' })

function dashboard(withEntries: boolean) {
  return {
    totalIncome: 0,
    totalExpenses: withEntries ? 120 : 0,
    balance: 1000,
    momBalanceDelta: null,
    momIncomeDelta: null,
    momExpenseDelta: null,
    comparedWith: null,
    incomeByCategory: [],
    expenseByCategory: [],
    recentTransactions: withEntries
      ? [{ id: 1, description: 'Paid ahead', amount: 120, type: 'expense', date: `${nextKey}-05` }]
      : [],
    upcomingBills: [],
  }
}

function mockApi(withEntries: boolean) {
  mockApiHouseholdGet.mockImplementation(async (url: string) => {
    if (url.startsWith('/api/bills/calendar')) {
      return {
        days: { '4': [{ id: 7, name: 'Rent', date: `${nextKey}-04`, amount: 800 }] },
        summary: { totalAmount: 800 },
      }
    }
    if (url.startsWith('/api/budgets/summary')) return []
    return {}
  })
  vi.spyOn(api, 'getDashboard').mockResolvedValue(dashboard(withEntries) as never)
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [{ month: nextKey, income: 0, expense: withEntries ? 120 : 0 }],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({ totalNetWorth: 1000, timeline: [] })
  vi.spyOn(api, 'getTags').mockResolvedValue([])
}

function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
  return host
}

beforeEach(() => {
  localStorage.clear()
  setPage('dashboard')
  window.history.replaceState(null, '', `#dashboard?period=${nextKey}`)
  setPeriod(monthPeriod(next.getFullYear(), next.getMonth()))
  mockApiHouseholdGet.mockReset()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const q = (host: HTMLElement, id: string) => host.querySelector(`[data-test-id="${id}"]`)

describe('the month line, on the Dashboard', () => {
  it('is drawn when the figures could not be read, too', async () => {
    mockApi(false)
    vi.spyOn(api, 'getDashboard').mockRejectedValue(new Error('no answer'))
    vi.spyOn(api, 'getDashboardCharts').mockRejectedValue(new Error('no answer'))
    vi.spyOn(api, 'getNetWorth').mockRejectedValue(new Error('no answer'))
    const host = mount()
    await vi.waitFor(() => {
      expect(q(host, 'dashboard-month-line')?.getAttribute('data-state')).toBe('shown')
    })
  })
})

describe('a month that has not started, on the Dashboard', () => {
  it('without entries: the Summary says when it starts, the hero that it has no entries yet', async () => {
    mockApi(false)
    const host = mount()
    await vi.waitFor(() => {
      expect(q(host, 'summary-starts')?.textContent).toMatch(
        new RegExp(`^${nextName} starts (tomorrow|in \\d+ days)\\.$`)
      )
    })
    await vi.waitFor(() => {
      expect(q(host, 'summary-upcoming-bills')?.textContent).toBe('1 bill due€800.00')
    })
    const hero = q(host, 'dashboard-charts')!
    expect(hero.textContent).toContain(`No entries in ${nextName} yet.`)
    expect(hero.textContent).not.toContain('starts')
    expect(hero.textContent).not.toContain('You kept')
    expect(host.querySelector('[role="radiogroup"]')).toBeNull()
  })

  it('with entries dated ahead: the ordinary rows and sentence, and no change lines', async () => {
    mockApi(true)
    const host = mount()
    await vi.waitFor(() => {
      expect(q(host, 'summary-select-kept')).not.toBeNull()
    })
    expect(q(host, 'summary-upcoming')).toBeNull()
    expect(q(host, 'dashboard-metric-change')?.textContent).not.toMatch(/vs /)
    expect(
      host.querySelectorAll('[data-test-id="dashboard-metric-change"] [data-arrow]')
    ).toHaveLength(0)
    const hero = q(host, 'dashboard-charts')!
    expect(hero.textContent).toContain('You kept')
    expect(hero.textContent).not.toContain('No entries')
  })
})

describe('the month line on a Dashboard left open', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('has its dot on the new day once a device that slept past midnight wakes', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 22, 0) })
    setPeriod(monthPeriod(2026, 11))
    mockApi(false)
    const host = mount()
    const line = () => q(host, 'dashboard-month-line')!.querySelector('[role="img"]')!
    expect(line().getAttribute('aria-label')).toContain('day 24 of 31')
    vi.setSystemTime(new Date(2026, 11, 25, 9, 0))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(line().getAttribute('aria-label')).toContain('day 25 of 31')
  })
})
