import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOCUS_STORAGE_KEY } from '../dashboardFocus'
import type * as ApiModule from '../../../core/api'

vi.mock('../../../components/BadgeRail', () => ({
  default: () => <div data-test-id="badge-rail" />,
  streakLabel: (n: number) =>
    n === 0 ? 'Start a streak' : n === 1 ? '1 month in a row' : `${n} months in a row`,
}))
vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => <div data-test-id="next-step" />,
}))
vi.mock('../../../components/Dashboard/BudgetAlertsCard', () => ({
  default: () => <div data-test-id="budget-alerts-card" />,
}))
vi.mock('../../../components/Dashboard/RecurringInsightsCard', () => ({
  default: () => <div data-test-id="recurring-insights-card" />,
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

import { api } from '../../../core/api'
import { setPage } from '../../../core/appStore'
import DashboardRedesign from '../DashboardRedesign'

let dispose: (() => void) | undefined

function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
  return host
}

beforeEach(() => {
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
    byCategory: [],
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
  vi.restoreAllMocks()
  document.body.innerHTML = ''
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

    const viewsBtn = host.querySelector('[data-test-id="dashboard-views"]') as HTMLButtonElement
    viewsBtn.click()
    expect(host.querySelector('[data-test-id="dashboard-tag-filter"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-refresh"]')).not.toBeNull()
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
