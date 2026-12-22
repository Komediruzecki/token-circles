/**
 * The Dashboard's Subscriptions view reads bills and recurring rules on its own, not through the
 * Dashboard's metrics. Refresh data in the Views panel reloaded the rest of the Dashboard and left
 * this view as it was; a link landing on the view while it was open did not read again either.
 *
 * Bills and recurring rules carry no tags, so a tag filter cannot narrow this view: the tag banner
 * says so here instead of "Filtered by tag".
 *
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localToday } from '../../../utils/period'
import type * as ApiModule from '../../../core/api'
import type * as GuidanceModule from '../../../core/guidance'

vi.mock('../../../components/BadgeRail', () => ({
  default: () => <div data-test-id="badge-rail" />,
  streakLabel: () => 'Start a streak',
}))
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
vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, apiHouseholdGet: vi.fn().mockResolvedValue({ dates: {} }) }
})

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateForRequest } from '../../../core/dataVersions'
import DashboardRedesign from '../DashboardRedesign'

let dispose: (() => void) | undefined
let host: HTMLDivElement
let bills: unknown[] = []

function dayAhead(days: number): string {
  const [y, m, d] = localToday().split('-').map(Number)
  const date = new Date(y!, m! - 1, d! + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

const bill = (id: number, name: string) => ({
  id,
  name,
  amount: 12.5,
  due_date: dayAhead(6),
  frequency: 'monthly',
  type: 'bill',
  is_active: 1,
  category_id: null,
})

const tableNames = () =>
  [...host.querySelectorAll('[data-test-id="subs-table-row"]')].map((row) =>
    row.querySelector('td')?.textContent?.trim()
  )

function mountAt(hash: string) {
  window.history.replaceState(null, '', hash)
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
}

beforeEach(() => {
  localStorage.clear()
  // The bill list is shared between readers per write (dashboardBills.ts): start each case clean.
  __resetDataVersionsForTest()
  setPage('dashboard')
  bills = [bill(1, 'Sample Water Bill')]
  vi.spyOn(api, 'getDashboard').mockResolvedValue({
    totalIncome: 0,
    totalExpenses: 0,
    balance: 0,
    incomeByCategory: [],
    expenseByCategory: [],
    recentTransactions: [],
    upcomingBills: [],
  } as never)
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({ totalNetWorth: 0, timeline: [] })
  vi.spyOn(api, 'getTags').mockResolvedValue([{ id: 3, name: 'Home', color: '#6e9bff' }] as never)
  vi.spyOn(api, 'getBills').mockImplementation(async () => bills as never)
  vi.spyOn(api, 'getRecurring').mockResolvedValue([] as never)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe("the Dashboard's Subscriptions view reads again", () => {
  it('on Refresh data in the Views panel', async () => {
    mountAt('#dashboard?focus=subscriptions')
    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Water Bill'])
    })

    bills = [bill(1, 'Sample Water Bill'), bill(2, 'Sample Gym Pass')]
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-views"]')!.click()
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-refresh"]')!.click()

    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Water Bill', 'Sample Gym Pass'])
    })
  })

  it('when a link lands on the view while it is open', async () => {
    mountAt('#dashboard?focus=subscriptions')
    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Water Bill'])
    })

    bills = [bill(2, 'Sample Gym Pass')]
    window.history.replaceState(null, '', '#bills')
    window.location.hash = '#dashboard?focus=subscriptions'

    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Gym Pass'])
    })
  })
})

describe('after a write', () => {
  it('reads the bill list once, for the Subscriptions focus and the Activity feeds both', async () => {
    const getBills = vi.spyOn(api, 'getBills')
    const reads = () => getBills.mock.calls.length
    mountAt('#dashboard?focus=subscriptions')
    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Water Bill'])
    })
    // The figures are in, and the Activity feeds the Dashboard refreshes after them have read.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const before = reads()

    // A category renamed in another tab: the bills join its name, and the figures move with it.
    bills = [bill(1, 'Sample Water Bill'), bill(2, 'Sample Gym Pass')]
    invalidateForRequest('/api/categories/1', 'PUT', true)
    await vi.waitFor(() => {
      expect(tableNames()).toEqual(['Sample Water Bill', 'Sample Gym Pass'])
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(reads() - before).toBe(1)
  })
})

describe('the tag banner on the Subscriptions view', () => {
  it('says the view lists every bill, where the other views say they are filtered', async () => {
    mountAt('#dashboard?focus=subscriptions&tag=3')
    const banner = () => host.querySelector<HTMLElement>('[data-test-id="dashboard-tag-banner"]')
    await vi.waitFor(() => {
      expect(banner()).not.toBeNull()
    })
    expect(banner()!.textContent).not.toContain('Filtered by tag')
    expect(banner()!.textContent).toContain(
      'Bills and subscriptions have no tags, so this view lists all of them.'
    )
    expect(banner()!.dataset.filtersView).toBe('false')

    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-focus-spending"]')!.click()
    await vi.waitFor(() => {
      expect(banner()!.textContent).toContain('Filtered by tag: Home')
    })
    expect(banner()!.dataset.filtersView).toBe('true')
  })
})
