/**
 * Every chart's drawer opens on the period the chart shows. maff's report: with 2025 picked, the
 * Dashboard's expenses chart said what was spent in 2025, but a tapped month bar opened that month
 * of the current year. The bars were always the last twelve months, whatever the period.
 *
 * One test per drill-down, each failing before the fix:
 * - Overview month bars: the chart asks for the period's months, a bar's drawer reads that month,
 *   a range's first bar only the range's days in it, and the drawer names the days it is for.
 * - Net worth points: a past month's point opened today's balance; it opens that month.
 * - Spending's category bars on a year: they were the first month's budget rows beside the
 *   year's spending; they are the year's spending, and a bar's drawer reads the year.
 * - Spending's month calendar on a year: it was January; it is the year's last month, and a day
 *   opens that day.
 *
 * The drawer's own read of the matching entries (/api/transactions?…) says which dates it opened.
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { period, setPeriod } from '../../core/periodStore'
import { yearPeriod } from '../../utils/period'
import type { Period } from '../../utils/period'

const YEAR = new Date().getFullYear() - 1

let reads: string[] = []
let chartCalls: unknown[][] = []
let budgetRows: unknown[] = []
/** What /api/dashboard gives beside the groceries. */
let moreSpending: unknown[] = []

function rawRead(url: string): unknown {
  reads.push(url)
  switch (url.split('?')[0]) {
    case '/api/analytics/daily-heatmap':
      return { dates: { [`${YEAR}-12-15`]: 42 } }
    case '/api/budgets/summary':
      return budgetRows
    case '/api/transactions':
      return { rows: [], total: 0 }
    default:
      return []
  }
}

const typed: Record<string, (...args: unknown[]) => Promise<unknown>> = {
  getDashboard: async () => ({
    totalIncome: 0,
    totalExpenses: 900,
    balance: 1000,
    incomeByCategory: [],
    expenseByCategory: [
      { category_id: 7, category_name: 'Sample Groceries', category_color: '#6e9bff', amount: 900 },
      ...moreSpending,
    ],
    recentTransactions: [],
    upcomingBills: [],
  }),
  getDashboardCharts: async (...args: unknown[]) => {
    chartCalls.push(args)
    return {
      monthly: [
        { month: `${YEAR}-03`, income: 0, expense: 40 },
        { month: `${YEAR}-06`, income: 0, expense: 25 },
      ],
      cashFlow: [],
      currency: 'EUR',
    }
  },
  getNetWorth: async () => ({
    totalNetWorth: 1000,
    timeline: [
      { month: `${YEAR}-03`, balance: 700, netChange: 0 },
      { month: `${YEAR}-04`, balance: 820, netChange: 120 },
    ],
  }),
  getTags: async () => [],
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => rawRead(url)),
    apiHouseholdGet: vi.fn(async (url: string) => rawRead(url)),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
  await import('../budgetsRedesign/BudgetsRedesign')
}, 120_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  reads = []
  chartCalls = []
  budgetRows = []
  moreSpending = []
  history.replaceState(null, '', '#')
  localStorage.clear()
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

async function mountDashboard(period: Period, focus: string, metric = 'expenses') {
  setPeriod(period)
  localStorage.setItem('dashboard_focus', focus)
  localStorage.setItem('dashboard_summary_metric', metric)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
}

const el = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const drawer = () => document.querySelector<HTMLElement>('[data-test-id="trace-drawer"]')
const shownIn = (part: string) =>
  drawer()?.querySelector(`[data-test-id="trace-drawer-${part}"]`)?.textContent

/** The dates of the drawer's read of its entries. */
async function drawerDates(): Promise<{ from: string | null; to: string | null }> {
  let url = ''
  await vi.waitFor(() => {
    url = reads.filter((r) => r.startsWith('/api/transactions')).at(-1) ?? ''
    expect(url).not.toBe('')
  })
  const params = new URLSearchParams(url.split('?')[1])
  return { from: params.get('startDate'), to: params.get('endDate') }
}

describe('the Overview chart, with a past year picked', () => {
  it("asks for the year's months, and a tapped bar opens that month of the year", async () => {
    await mountDashboard(yearPeriod(YEAR), 'overview')
    await vi.waitFor(() => {
      expect(el('svg-bar-0')).not.toBeNull()
    })
    expect(chartCalls.at(-1)?.[3]).toEqual({ from: `${YEAR}-01-01`, to: `${YEAR}-12-31` })

    el('svg-bar-0')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    expect(await drawerDates()).toEqual({ from: `${YEAR}-03-01`, to: `${YEAR}-03-31` })
    // The figure is the month's, so the drawer names the month and not the months of the chart.
    expect(shownIn('title')).toBe('Expenses')
    expect(shownIn('days')).toBe(`March ${YEAR}`)
    expect(shownIn('total')).toBe('€40.00')
    expect(drawer()!.textContent).not.toContain('Last 12 months')
    expect(drawer()!.textContent).not.toContain('December')
  })

  it("keeps a range's first bar to the days of the range in it", async () => {
    await mountDashboard(
      { mode: 'range', year: YEAR, from: `${YEAR}-03-12`, to: `${YEAR}-07-05`, preset: 'custom' },
      'overview'
    )
    await vi.waitFor(() => {
      expect(el('svg-bar-0')).not.toBeNull()
    })
    expect(chartCalls.at(-1)?.[3]).toEqual({ from: `${YEAR}-03-12`, to: `${YEAR}-07-05` })
    el('svg-bar-0')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(await drawerDates()).toEqual({ from: `${YEAR}-03-12`, to: `${YEAR}-03-31` })
    expect(shownIn('days')).toBe(`12 Mar – 31 Mar ${YEAR}`)
  })
})

describe('a net worth point', () => {
  it('opens the month tapped, not today', async () => {
    await mountDashboard(yearPeriod(YEAR), 'overview', 'networth')
    await vi.waitFor(() => {
      expect(el('svg-line-point-0')).not.toBeNull()
    })
    el('svg-line-point-0')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    expect(shownIn('title')).toBe('Net worth')
    expect(shownIn('days')).toBe(`March ${YEAR}`)
    expect(shownIn('total')).toBe('€700.00')
    expect(shownIn('formula')).toBe('At the end of the month')
    expect(await drawerDates()).toEqual({ from: `${YEAR}-03-01`, to: `${YEAR}-03-31` })
  })
})

describe('the Spending view, with a past year picked', () => {
  it("draws the year's category spending, and a bar opens the year", async () => {
    budgetRows = [
      {
        category_id: 3,
        category_name: 'Sample Rent',
        amount: 200,
        spent: 100,
        effective_budget: 200,
      },
    ]
    await mountDashboard(yearPeriod(YEAR), 'spending')
    await vi.waitFor(() => {
      expect(el('ranked-bar-7')).not.toBeNull()
    })
    expect(el('ranked-bar-3')).toBeNull()
    expect(el('spending-category-bars')!.getAttribute('aria-label')).toBe(
      `Category spending in ${YEAR}.`
    )

    el('ranked-bar-7')!.click()
    expect(await drawerDates()).toEqual({ from: `${YEAR}-01-01`, to: `${YEAR}-12-31` })
  })

  it('opens the entries without a category, which the Worker gives no name', async () => {
    moreSpending = [{ category_id: null, category_name: null, amount: 120 }]
    await mountDashboard(yearPeriod(YEAR), 'spending')
    await vi.waitFor(() => {
      expect(el('ranked-bar-Uncategorized')).not.toBeNull()
    })
    el('ranked-bar-Uncategorized')!.click()
    expect(shownIn('title')).toBe('Uncategorized')
    drawer()!
      .querySelector<HTMLButtonElement>('[data-test-id="trace-drawer-open-transactions"]')!
      .click()
    const opened = Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1]))
    expect(opened).toMatchObject({
      from: `${YEAR}-01-01`,
      to: `${YEAR}-12-31`,
      type: 'expense',
      uncategorised: '1',
      trace: `Uncategorized (${YEAR})`,
    })
    expect(opened).not.toHaveProperty('category')
  })

  it("shows the year's last month in the calendar, and a day opens that day", async () => {
    await mountDashboard(yearPeriod(YEAR), 'spending')
    await vi.waitFor(() => {
      expect(el('spending-month-calendar')?.querySelector('h2')?.textContent).toBe(
        `December ${YEAR}`
      )
    })
    expect(reads).toContain(`/api/budgets/summary?year=${YEAR}&month=12`)
    const day = () =>
      [
        ...(el('spending-month-heatgrid')?.querySelectorAll<HTMLButtonElement>('button') ?? []),
      ].find((b) => b.textContent?.trim() === '15')
    await vi.waitFor(() => {
      expect(day()).toBeDefined()
    })
    day()!.click()
    expect(await drawerDates()).toEqual({ from: `${YEAR}-12-15`, to: `${YEAR}-12-15` })
    expect(shownIn('days')).toBe(`15 Dec ${YEAR}`)
  })
})

describe('Budgets, with a year carried over from another page', () => {
  it("opens on the year's last month, says so, and steps by month from there", async () => {
    setPeriod(yearPeriod(YEAR))
    setPage('budgets')
    const { default: Budgets } = await import('../budgetsRedesign/BudgetsRedesign')
    dispose = render(() => <Budgets />, host)
    await vi.waitFor(() => {
      expect(reads).toContain(`/api/budgets/zero-based?month=${YEAR}-12`)
    })
    expect(reads.some((r) => r.includes(`month=${YEAR}-01`))).toBe(false)
    expect(el('period-label')!.textContent?.trim()).toBe(`December ${YEAR}`)
    expect(el('budgets-month-note')!.textContent?.trim()).toBe(
      `Budgets are monthly, so ${YEAR} opens on December ${YEAR}.`
    )
    expect(el('period-next')!.getAttribute('aria-label')).toBe('Next month')

    el('period-next')!.click()

    expect(period()).toEqual({ mode: 'month', year: YEAR + 1, month: 0, preset: undefined })
    await vi.waitFor(() => {
      expect(el('period-label')!.textContent?.trim()).toBe(`January ${YEAR + 1}`)
    })
    expect(el('budgets-month-note')).toBeNull()
  })
})
