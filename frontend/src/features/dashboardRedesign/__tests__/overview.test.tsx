import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SUMMARY_METRIC_KEY } from '../SummaryCard'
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
import { localToday } from '../../../utils/period'
import DashboardRedesign from '../DashboardRedesign'

let dispose: (() => void) | undefined

function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <DashboardRedesign />, host)
  return host
}

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta)
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

const todayIso = localToday()

function mockDefaultApi() {
  mockApiHouseholdGet.mockResolvedValue({
    dates: {
      [`${todayIso.slice(0, 4)}-01-10`]: 120,
      [`${todayIso.slice(0, 4)}-02-14`]: 420,
    },
  })
  vi.spyOn(api, 'getDashboard').mockResolvedValue({
    totalIncome: 5461.12,
    totalExpenses: 253.95,
    balance: 171638.17,
    momBalanceDelta: 5189.27,
    momIncomeDelta: 2649.66,
    momExpenseDelta: -1708.6,
    incomeByCategory: [],
    expenseByCategory: [
      { category_id: 1, category_name: 'Subscriptions', category_color: '#6e9bff', amount: 158.95 },
      { category_id: 2, category_name: 'Housing', category_color: '#ff9060', amount: 95 },
    ],
    recentTransactions: [
      {
        id: 1,
        description: 'Building Fee',
        amount: 95,
        type: 'expense',
        date: todayIso,
        account_id: 1,
        category_id: 2,
        category_name: 'Housing',
      },
    ],
    upcomingBills: [
      {
        id: 10,
        name: 'Mobile plan',
        amount: 24,
        frequency: 'monthly',
        due_day: Number(addDaysIso(todayIso, 1).slice(8, 10)),
        next_due_date: addDaysIso(todayIso, 1),
        is_active: true,
      },
      {
        id: 11,
        name: 'Internet',
        amount: 39,
        frequency: 'monthly',
        due_day: Number(addDaysIso(todayIso, 2).slice(8, 10)),
        next_due_date: addDaysIso(todayIso, 2),
        is_active: true,
      },
    ],
  } as never)
  vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
    monthly: [
      { month: '2026-11', income: 2811.46, expense: 1962.55 },
      { month: '2026-12', income: 5461.12, expense: 253.95 },
    ],
    cashFlow: [],
    currency: 'EUR',
  })
  vi.spyOn(api, 'getNetWorth').mockResolvedValue({
    totalNetWorth: 171638.17,
    timeline: [
      { month: '2026-11', balance: 166448.9, netChange: 1200 },
      { month: '2026-12', balance: 171638.17, netChange: 5189.27 },
    ],
  })
  vi.spyOn(api, 'getTags').mockResolvedValue([])
}

beforeEach(() => {
  localStorage.clear()
  setPage('dashboard')
  window.history.replaceState(null, '', '#dashboard')
  mockApiHouseholdGet.mockReset()
  mockDefaultApi()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('DashboardRedesign Overview (PR 3)', () => {
  it('defaults Summary to Kept and switches hero title, sentence and plot per row', async () => {
    const host = mount()

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="dashboard-metric-networth-value"]')?.textContent
      ).toBe('€171,638.17')
    })

    const keptBtn = host.querySelector('[data-test-id="summary-select-kept"]') as HTMLButtonElement
    expect(keptBtn.getAttribute('aria-checked')).toBe('true')
    expect(host.querySelector('[data-test-id="dashboard-charts"] h2')?.textContent).toBe(
      'Kept each month'
    )
    expect(host.querySelector('[data-test-id="overview-hero-bars"]')).not.toBeNull()

    const nwBtn = host.querySelector(
      '[data-test-id="summary-select-networth"]'
    ) as HTMLButtonElement
    nwBtn.click()
    expect(nwBtn.getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem(SUMMARY_METRIC_KEY)).toBe('networth')
    expect(host.querySelector('[data-test-id="dashboard-charts"] h2')?.textContent).toBe(
      'Net worth'
    )
    expect(host.querySelector('[data-test-id="overview-hero-line"]')).not.toBeNull()

    const incBtn = host.querySelector('[data-test-id="summary-select-income"]') as HTMLButtonElement
    incBtn.click()
    expect(host.querySelector('[data-test-id="dashboard-charts"] h2')?.textContent).toBe(
      'Income each month'
    )
    expect(host.querySelector('[data-test-id="overview-hero-bars"]')).not.toBeNull()

    const expBtn = host.querySelector(
      '[data-test-id="summary-select-expenses"]'
    ) as HTMLButtonElement
    expBtn.click()
    expect(host.querySelector('[data-test-id="dashboard-charts"] h2')?.textContent).toBe(
      'Expenses each month'
    )
  })

  it('supports keyboard arrows on Summary rows and opens TraceDrawer via chevron or right-click', async () => {
    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="summary-select-kept"]')).not.toBeNull()
    })

    const keptBtn = host.querySelector('[data-test-id="summary-select-kept"]') as HTMLButtonElement
    keptBtn.focus()
    keptBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(
      host.querySelector('[data-test-id="summary-select-expenses"]')?.getAttribute('aria-checked')
    ).toBe('true')

    const traceBtn = host.querySelector(
      '[data-test-id="dashboard-trace-expenses"]'
    ) as HTMLButtonElement
    const drawerTitle = () =>
      document.querySelector('[data-test-id="trace-drawer-title"]')?.textContent
    traceBtn.click()
    await vi.waitFor(() => {
      expect(drawerTitle()).toBe('Expenses')
    })

    // Close drawer, then open via right-click on Income row.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const incomeRow = host.querySelector('[data-test-id="dashboard-metric-income"]') as HTMLElement
    incomeRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => {
      expect(drawerTitle()).toBe('Income')
    })
  })

  it('exposes all PR 3 test hooks, at most one warm element, year grid, and no offline banner of its own', async () => {
    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-year-heatgrid"]')).not.toBeNull()
    })

    for (const id of [
      'dashboard-metrics',
      'dashboard-metric-networth',
      'dashboard-metric-income',
      'dashboard-metric-expenses',
      'dashboard-metric-balance',
      'dashboard-metric-networth-value',
      'dashboard-metric-change',
      'dashboard-scope-networth',
      'dashboard-scope-income',
      'dashboard-scope-expenses',
      'dashboard-scope-balance',
      'dashboard-charts',
      'dashboard-transactions',
      'dashboard-transaction-item',
      'dashboard-overview-deck',
      'dashboard-where-it-went',
      'dashboard-year-grid',
    ]) {
      expect(host.querySelector(`[data-test-id="${id}"]`), id).not.toBeNull()
    }

    // Two bills are due within 3 days, yet only the soonest takes the warm accent.
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBeLessThanOrEqual(1)

    // Offline is said once for the whole app (ConnectionNotice), not by the Dashboard's own card.
    window.dispatchEvent(new Event('offline'))
    expect(host.querySelector('[data-test-id="dashboard-offline-note"]')).toBeNull()
    window.dispatchEvent(new Event('online'))
  })

  it('keeps the four Summary metric rows visible on an empty month when prior months have history', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue({
      totalIncome: 0,
      totalExpenses: 0,
      balance: 0,
      momBalanceDelta: 0,
      momIncomeDelta: -3000,
      momExpenseDelta: -1400,
      incomeByCategory: [],
      expenseByCategory: [],
      recentTransactions: [],
      upcomingBills: [],
    } as never)
    vi.spyOn(api, 'getDashboardCharts').mockResolvedValue({
      monthly: [
        { month: '2026-11', income: 3000, expense: 1400 },
        { month: '2026-12', income: 0, expense: 0 },
      ],
      cashFlow: [],
      currency: 'EUR',
    })
    vi.spyOn(api, 'getNetWorth').mockResolvedValue({
      totalNetWorth: 0,
      timeline: [],
    })

    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-metric-income"]')?.textContent).toContain(
        '0.00'
      )
    })
    expect(host.querySelector('[data-test-id="summary-select-kept"]')).not.toBeNull()
  })

  it('shows Summary empty state when both the selected period and history are empty', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue({
      totalIncome: 0,
      totalExpenses: 0,
      balance: 0,
      momBalanceDelta: 0,
      momIncomeDelta: 0,
      momExpenseDelta: 0,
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
    vi.spyOn(api, 'getNetWorth').mockResolvedValue({
      totalNetWorth: 0,
      timeline: [],
    })

    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-metrics"]')?.textContent).toContain(
        'No entries in'
      )
    })
    expect(host.querySelector('[data-test-id="dashboard-metric-income"]')).toBeNull()
  })

  it('shows error card with Retry when dashboard metrics fail to load', async () => {
    vi.spyOn(api, 'getDashboard').mockRejectedValue(new Error('network down'))
    const host = mount()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="dashboard-metrics"]')?.textContent).toContain(
        "Couldn't load this."
      )
    })
    expect(host.querySelector('[data-test-id="dashboard-metrics"] button')?.textContent).toContain(
      'Try again'
    )
  })

  it('imports neither chart.js nor d3 and uses zero backdrop-filter across dashboardRedesign', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const featureDir = join(dir, '..')
    const files = readdirSync(featureDir).filter(
      (f) => f.endsWith('.ts') || f.endsWith('.tsx') || f.endsWith('.css')
    )
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const content = readFileSync(join(featureDir, file), 'utf8')
      if (file.endsWith('.ts') || file.endsWith('.tsx')) {
        expect(content, `${file} must not import chart.js`).not.toMatch(/from\s+['"]chart\.js/)
        expect(content, `${file} must not import d3`).not.toMatch(/from\s+['"]d3/)
        expect(content, `${file} must not import ChartWrapper`).not.toMatch(/ChartWrapper/)
        expect(content, `${file} must not import SankeyChart`).not.toMatch(/SankeyChart/)
      }
      if (file.endsWith('.css')) {
        expect(content, `${file} must not use backdrop-filter`).not.toMatch(
          /(?:-webkit-)?backdrop-filter\s*:/
        )
      }
    }
  })
})
