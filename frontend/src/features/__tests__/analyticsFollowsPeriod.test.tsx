/**
 * Analytics follows the period picked: a year, a month or a custom range, as the Dashboard does
 * (#840). It followed only a year or a month's year: a range carried over from another page left
 * every figure, chart and drawer on whatever year the page showed before, and a month showed its
 * whole year under "Income (2025)".
 *
 * Each test fails on the page before the fix: its reads asked for `months=24` from today and
 * `year=`, never the period's days.
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { period, setPeriod } from '../../core/periodStore'
import { label, monthPeriod, yearPeriod } from '../../utils/period'
import type { Period } from '../../utils/period'

let reads: string[] = []
/** What /api/stats/monthly answers, by the `from` it is asked for. */
let monthly: Record<string, { month: string; income: number; expense: number }[]> = {}

const RANGE: Period = {
  mode: 'range',
  year: 2025,
  from: '2025-03-12',
  to: '2025-07-05',
  preset: 'custom',
}

function rawRead(url: string): unknown {
  reads.push(url)
  const [path, query = ''] = url.split('?')
  const params = new URLSearchParams(query)
  switch (path) {
    case '/api/stats/monthly':
      return monthly[params.get('from') ?? ''] ?? []
    case '/api/analytics/category-trends':
      return params.get('type') === 'expense'
        ? { labels: [], datasets: [{ category: 'Sample Groceries', data: [140] }] }
        : { labels: [], datasets: [{ category: 'Sample Salary', data: [900] }] }
    case '/api/analytics/daily-heatmap':
      return { dates: { [`${params.get('year')}-05-14`]: 12 } }
    case '/api/transactions':
      return { rows: [], total: 0 }
    default:
      return []
  }
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const typed: Record<string, () => Promise<unknown>> = {
    getTransactionYears: async () => ({ years: [2024, 2025, 2026] }),
    getTags: async () => [],
  }
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => rawRead(url)),
    apiHouseholdGet: vi.fn(async (url: string) => rawRead(url)),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../analyticsRedesign/AnalyticsRedesign')
}, 120_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  reads = []
  monthly = {}
  history.replaceState(null, '', '#analytics')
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
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

async function mount(p: Period) {
  setPeriod(p)
  setPage('analytics')
  const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
  dispose = render(() => <Analytics />, host)
  await vi.waitFor(() => {
    expect(el('analytics-kpi-strip')).not.toBeNull()
  })
}

const el = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const text = (id: string) => el(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
const readsOf = (path: string) => reads.filter((u) => u.split('?')[0] === path)
const inspectMonths = () =>
  [...(el('analytics-monthly-month')?.querySelectorAll('option') ?? [])].map((o) =>
    o.textContent?.trim()
  )

/** The dates of the drawer's read of its entries. */
async function drawerDates(): Promise<{ from: string | null; to: string | null }> {
  let url = ''
  await vi.waitFor(() => {
    url = readsOf('/api/transactions').at(-1) ?? ''
    expect(url).not.toBe('')
  })
  const params = new URLSearchParams(url.split('?')[1])
  return { from: params.get('startDate'), to: params.get('endDate') }
}

describe('a custom range carried over to Analytics', () => {
  beforeEach(() => {
    monthly['2025-03-12'] = [
      { month: '2025-03', income: 300, expense: 40 },
      { month: '2025-05', income: 600, expense: 100 },
    ]
  })

  it("asks for the range's days, and its figures and charts are the range's", async () => {
    await mount(RANGE)
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2025-03-12&to=2025-07-05'
    )
    expect(reads).toContain(
      '/api/analytics/category-trends?type=expense&from=2025-03-12&to=2025-07-05'
    )
    await vi.waitFor(() => {
      expect(text('analytics-monthly-expense')).toContain('140')
    })
    expect(text('analytics-monthly-income')).toContain('900')
    // The header names the range; the year list follows it.
    const picked = el('analytics-trends-year') as HTMLSelectElement
    expect(picked.selectedOptions[0]?.textContent?.trim()).toBe(label(RANGE))
    // The chart's months are the range's.
    expect(inspectMonths()).toEqual(['Mar 2025', 'Apr 2025', 'May 2025', 'Jun 2025', 'Jul 2025'])
    expect(text('analytics-income-expense-card')).toContain(`760 in ${label(RANGE)}, averaging`)
    expect(text('analytics-income-expense-card')).toMatch(/You kept \D*760 in/)
  })

  it("opens the range's days from a figure and from a category", async () => {
    await mount(RANGE)
    el('analytics-monthly-expense')!.click()
    expect(await drawerDates()).toEqual({ from: '2025-03-12', to: '2025-07-05' })
    reads = []
    await vi.waitFor(() => {
      expect(el('ranked-bar-Sample Groceries')).not.toBeNull()
    })
    el('ranked-bar-Sample Groceries')!.click()
    expect(await drawerDates()).toEqual({ from: '2025-03-12', to: '2025-07-05' })
  })

  it('draws the heatmap for the year it falls in and says so', async () => {
    await mount(RANGE)
    expect(readsOf('/api/analytics/daily-heatmap')).toContain(
      '/api/analytics/daily-heatmap?year=2025&type=expense'
    )
    const card = text('analytics-heatmap-card')
    expect(card).toContain('Daily spending, 2025')
    expect(card).toContain('Heatmaps show whole years, so this one shows 2025.')
  })

  it("splits the range's months into the quarters they fall in", async () => {
    await mount(RANGE)
    el('analytics-tab-trends')!.click()
    await vi.waitFor(() => {
      expect(el('analytics-quarters-table')).not.toBeNull()
    })
    const rows = [...el('analytics-quarters-table')!.querySelectorAll('tbody tr td:first-child')]
    expect(rows.map((td) => td.textContent?.trim())).toEqual([
      'Q1 2025 (Mar)',
      'Q2 2025',
      'Q3 2025 (Jul)',
    ])
  })

  it('steps to the whole years either side with the year arrows', async () => {
    await mount(RANGE)
    host.querySelector<HTMLButtonElement>('[aria-label="Previous year"]')!.click()
    expect(period()).toEqual(yearPeriod(2024))
  })
})

describe('a month on Analytics', () => {
  it('counts the month, charts the twelve months up to it, and compares with the month before', async () => {
    monthly['2024-04-01'] = [
      { month: '2024-04', income: 1000, expense: 999 },
      { month: '2025-03', income: 500, expense: 120 },
    ]
    monthly['2025-02-01'] = [{ month: '2025-02', income: 400, expense: 100 }]
    await mount(monthPeriod(2025, 2))
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2024-04-01&to=2025-03-31'
    )
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2025-02-01&to=2025-02-28'
    )
    await vi.waitFor(() => {
      expect(text('analytics-monthly-kept')).toMatch(/\+\D*80 vs Feb 2025$/)
    })
    expect(text('analytics-monthly-income')).toContain('500')
    expect(text('analytics-monthly-income')).not.toContain('(2025)')
    const months = inspectMonths()
    expect(months).toHaveLength(12)
    expect([months[0], months[11]]).toEqual(['Apr 2024', 'Mar 2025'])
    expect(
      (el('analytics-monthly-month') as HTMLSelectElement).selectedOptions[0]?.textContent
    ).toBe('Mar 2025')
    expect(text('analytics-income-expense-card')).toContain(
      'The chart shows April 2024 to March 2025.'
    )
  })
})

describe('a year on Analytics', () => {
  it('reads the year and compares with the year before, as it did', async () => {
    monthly['2025-01-01'] = [{ month: '2025-06', income: 900, expense: 300 }]
    monthly['2024-01-01'] = [{ month: '2024-06', income: 500, expense: 400 }]
    await mount(yearPeriod(2025))
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2025-01-01&to=2025-12-31'
    )
    await vi.waitFor(() => {
      expect(text('analytics-monthly-kept')).toMatch(/\+\D*500 vs 2024$/)
    })
    expect(text('analytics-monthly-income')).toContain('Income (2025)')
    expect(inspectMonths()[0]).toMatch(/^January \d{4}$/)
    expect(inspectMonths()).toHaveLength(12)
  })
})

describe('a period still running on Analytics', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('compares the month so far with the same days of the month before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 12))
    monthly['2026-11-01'] = [{ month: '2026-11', income: 0, expense: 100 }]
    await mount(monthPeriod(2026, 11))
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2026-11-01&to=2026-11-21'
    )
    await vi.waitFor(() => {
      // No year on the month before today's: the line was cut for it at 360 px.
      expect(text('analytics-monthly-kept')).toMatch(/ vs 1–21 Nov$/)
    })
  })

  it('compares the year so far with the same days of the year before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 12))
    monthly['2025-01-01'] = [{ month: '2025-06', income: 500, expense: 400 }]
    await mount(yearPeriod(2026))
    expect(readsOf('/api/stats/monthly')).toContain(
      '/api/stats/monthly?from=2025-01-01&to=2025-12-21'
    )
    await vi.waitFor(() => {
      expect(text('analytics-monthly-kept')).toMatch(/ vs 1 Jan–21 Dec 2025$/)
    })
  })
})
