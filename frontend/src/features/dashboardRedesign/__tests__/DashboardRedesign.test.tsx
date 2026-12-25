import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOCUS_STORAGE_KEY } from '../dashboardFocus'
import type * as ApiModule from '../../../core/api'
import type * as GuidanceModule from '../../../core/guidance'

vi.mock('../../../components/BadgeRail', () => ({
  default: () => <div data-test-id="badge-rail" />,
  streakLabel: (n: number) =>
    n === 0 ? 'Start a streak' : n === 1 ? '1 month in a row' : `${n} months in a row`,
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
  return {
    ...actual,
    apiHouseholdGet: vi.fn().mockResolvedValue({ dates: {} }),
  }
})

vi.mock('../entrance', () => ({ playEntrance: vi.fn() }))

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import DashboardRedesign from '../DashboardRedesign'
import { playEntrance } from '../entrance'

let dispose: (() => void) | undefined

function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
  return host
}

beforeEach(() => {
  // In the month of the figures below.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  localStorage.clear()
  setPage('dashboard')
  window.history.replaceState(null, '', '#dashboard')
  vi.spyOn(api, 'getDashboard').mockResolvedValue({
    totalIncome: 5461.12,
    totalExpenses: 253.95,
    balance: 171638.17,
    momBalanceDelta: 5189.27,
    incomeByCategory: [],
    expenseByCategory: [
      { category_id: 1, category_name: 'Housing', category_color: '#6e9bff', amount: 95 },
    ],
    recentTransactions: [
      {
        id: 1,
        description: 'Building Fee',
        amount: 95,
        type: 'expense',
        date: '2026-12-03',
        account_id: 1,
        category_id: 1,
        category_name: 'Housing',
      },
    ],
    upcomingBills: [],
  } as never)
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [{ month: '2026-12', income: 5461.12, expense: 253.95 }],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({
    totalNetWorth: 171638.17,
    timeline: [{ month: '2026-12', balance: 171638.17, netChange: 5189.27 }],
  })
  vi.spyOn(api, 'getTags').mockResolvedValue([{ id: 3, name: 'Home', color: '#6e9bff' }] as never)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('the entrance of its cards', () => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

  beforeEach(() => {
    vi.mocked(playEntrance).mockClear()
  })

  it('plays once, as the page is first seen', async () => {
    mount()
    await frame()
    expect(playEntrance).toHaveBeenCalledTimes(1)
    setPage('budgets')
    setPage('dashboard')
    await frame()
    expect(playEntrance).toHaveBeenCalledTimes(1)
  })

  it("leaves another page's cards alone when the app opens there", async () => {
    // The app starts on the Dashboard and goes to the page of its address in the same moment.
    mount()
    setPage('settings')
    await frame()
    expect(playEntrance).not.toHaveBeenCalled()
    // Its own cards rise when the person comes to it.
    setPage('dashboard')
    await frame()
    expect(playEntrance).toHaveBeenCalledTimes(1)
  })
})

describe('DashboardRedesign shell (PR 1)', () => {
  it('renders required test ids, tour hooks, and summary figures on Overview', async () => {
    const host = mount()

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="dashboard-metric-networth-value"]')?.textContent
      ).toBe('€171,638.17')
    })

    for (const id of [
      'dashboard-container',
      'dashboard-header',
      'dashboard-period',
      'period-prev',
      'period-label',
      'period-next',
      'dashboard-views',
      'dashboard-metrics',
      'dashboard-charts',
      'dashboard-overview-deck',
      'dashboard-transactions',
      'dashboard-transaction-item',
    ]) {
      expect(host.querySelector(`[data-test-id="${id}"]`), id).not.toBeNull()
    }

    for (const tour of [
      'dashboard-header',
      'dashboard-period',
      'dashboard-metrics',
      'dashboard-charts',
      'overview-deck',
    ]) {
      expect(host.querySelector(`[data-tour="${tour}"]`), tour).not.toBeNull()
    }
  })

  it('moves between focus pills with ArrowRight without bubbling to document period handler', async () => {
    const host = mount()
    const docArrowSpy = vi.fn()
    document.addEventListener('keydown', docArrowSpy)

    const overviewTab = host.querySelector(
      '[data-test-id="dashboard-focus-overview"]'
    ) as HTMLButtonElement
    overviewTab.focus()
    overviewTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))

    expect(localStorage.getItem(FOCUS_STORAGE_KEY)).toBe('spending')
    expect(window.location.hash).toContain('focus=spending')
    expect(docArrowSpy).not.toHaveBeenCalled()
    document.removeEventListener('keydown', docArrowSpy)
  })

  it('restores focus and tag from #dashboard?focus=spending&tag=3 and exposes Views controls', async () => {
    window.history.replaceState(null, '', '#dashboard?focus=spending&tag=3')
    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-tag-banner"]')?.textContent).toContain(
        'Home'
      )
    })
    expect(
      host.querySelector('[data-test-id="dashboard-focus-spending"]')?.getAttribute('aria-selected')
    ).toBe('true')

    // The filter by a tag is on the header itself, beside Views.
    const filter = host.querySelector<HTMLSelectElement>('[data-test-id="dashboard-tag-filter"]')
    expect(filter?.selectedOptions[0]?.textContent).toBe('Home')

    const viewsBtn = host.querySelector('[data-test-id="dashboard-views"]') as HTMLButtonElement
    viewsBtn.click()
    expect(host.querySelector('[data-test-id="dashboard-views-more"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-views-row-metrics"]')).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(host.querySelector('[data-test-id="dashboard-panel-views"]')).toBeNull()
    expect(document.activeElement).toBe(viewsBtn)
  })

  it('opens real Search and Activity panels with Escape closing', () => {
    const host = mount()
    const activityBtn = host.querySelector(
      '[data-test-id="dashboard-activity"]'
    ) as HTMLButtonElement
    activityBtn.click()
    expect(host.querySelector('[data-test-id="activity-panel-body"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="activity-filter-all"]')).not.toBeNull()

    const searchBtn = host.querySelector('[data-test-id="dashboard-search"]') as HTMLButtonElement
    searchBtn.click()
    expect(host.querySelector('[data-test-id="dashboard-search-input"]')).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(host.querySelector('[data-test-id="dashboard-panel-search"]')).toBeNull()
  })

  it('renders period-pill-* test ids inside the period picker when opened', () => {
    const host = mount()
    const labelBtn = host.querySelector('[data-test-id="period-label"]') as HTMLButtonElement
    labelBtn.click()
    expect(document.querySelector('[data-test-id="period-pill-thisMonth"]')).not.toBeNull()
    expect(document.querySelector('[data-test-id="period-pill-all"]')).not.toBeNull()
  })
})

describe('the Upcoming card', () => {
  it("puts a payment that hasn't shown up on top as Needs you, with its question and actions", async () => {
    const post = vi.spyOn(await import('../../../core/api'), 'apiPost').mockResolvedValue({
      ok: true,
      paymentId: 9,
    } as never)
    vi.spyOn(api, 'getImportLogs').mockResolvedValue([])
    // The Dashboard reads the bills once between writes (dashboardBills.ts): this test's own list,
    // not one an earlier test's render left shared.
    __resetDataVersionsForTest()
    vi.spyOn(api, 'getBills').mockResolvedValue([
      {
        id: 7,
        name: 'Example Home Loan',
        amount: 640,
        due_date: '2026-10-10',
        category_id: null,
        recurring: true,
        last_paid_date: null,
        next_due_date: '2026-12-10',
        profile_id: 3,
        frequency: 'monthly',
        is_active: 1,
        type: 'bill',
        missed_payment: {
          state: 'missed',
          occurrence: '2026-12-10',
          misses: 1,
          since: null,
          imports: true,
        },
      },
    ] as never)
    const host = mount()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-needs-you-row"]')).not.toBeNull()
    })
    const row = host.querySelector('[data-test-id="dashboard-needs-you-row"]')!
    expect(row.textContent).toContain('Needs you')
    expect(row.querySelector('[data-test-id="missed-question"]')?.textContent).toMatch(
      /^Did you pay Example Home Loan this month\? The payment due 10 Dec hasn't shown up\.$/
    )
    row.querySelector<HTMLButtonElement>('[data-test-id="missed-paid-outside"]')!.click()
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        '/api/bills/7/mark-paid',
        { kind: 'outside', occurrence: '2026-12-10' },
        { profileId: 3 }
      )
    })
  })
})
