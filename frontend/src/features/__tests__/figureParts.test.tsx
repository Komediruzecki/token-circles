/**
 * The parts of a figure add up to it, in the drawer the Dashboard and Analytics open for it.
 *
 * The Dashboard's Expenses listed the six largest categories, each with its share of those six, and
 * Analytics the eight largest, rounded; neither had the entries without a category, so what stood
 * under a total was less than the total. Every category is listed now, to the cent, and each opens
 * its own entries.
 *
 * The pages that ship, against the real local-first router on fake-indexeddb, on 15 December 2026.
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { monthPeriod, yearPeriod } from '../../utils/period'
import type * as Api from '../../core/api'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

/** Analytics' reads that wait: those whose path begins with one of these, until `answer` is called. */
const held = vi.hoisted(() => ({
  paths: [] as string[],
  until: undefined as Promise<void> | undefined,
}))
const holdBack = (...paths: string[]): (() => void) => {
  let answer: () => void = () => {}
  held.paths = paths
  held.until = new Promise((go) => (answer = go))
  return answer
}
const CASH_FLOW = '/api/analytics/cash-flow'
const RANKING = '/api/analytics/category-trends'
const MONTHS = '/api/stats/monthly'
vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<typeof Api>()
  return {
    ...original,
    apiHouseholdGet: async (...args: Parameters<typeof original.apiHouseholdGet>) => {
      if (held.paths.some((path) => args[0].startsWith(path))) await held.until
      return original.apiHouseholdGet(...args)
    },
  }
})

/** Nine categories, the smallest last. */
const SPENT = [
  ['Rent', 800],
  ['Groceries', 240.5],
  ['Trips', 120],
  ['Clothes', 61],
  ['Eating out', 45.25],
  ['Fuel', 40],
  ['Books', 20],
  ['Gifts', 10],
  ['Stamps', 4.25],
] as const
const NO_CATEGORY = 59

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../analyticsRedesign/AnalyticsRedesign'),
    import('../dashboardRedesign/DashboardRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

const put = async (store: 'categories' | 'transactions' | 'tags', row: Record<string, unknown>) => {
  await (await getDB()).add(store, row as never)
}
const category = (id: number, name: string, more: Record<string, unknown> = {}) =>
  put('categories', {
    id,
    profile_id: 1,
    name,
    type: 'expense',
    color: '#59d2a2',
    icon: 'tag',
    parent_id: null,
    ...more,
  })
const entry = (id: number, amount: number, more: Record<string, unknown>) =>
  put('transactions', {
    id,
    profile_id: 1,
    type: 'expense',
    currency: 'EUR',
    exchange_rate: 1,
    account_id: null,
    category_id: null,
    notes: '',
    description: `Sample ${id}`,
    amount,
    amount_local: amount,
    date: '2026-11-10',
    created_at: '2026-11-10T09:00:00.000Z',
    ...more,
  })

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 15, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('dashboard_focus', 'overview')
  history.replaceState(null, '', '#')
  __resetDataVersionsForTest()
  held.paths = []
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Sample Self', created_at: '2026-01-01T00:00:00.000Z' })
  setProfiles([{ id: 1, name: 'Sample Self' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample Self' } as never)
  for (const [i, [name, amount]] of SPENT.entries()) {
    await category(i + 1, name)
    await entry(i + 1, amount, { category_id: i + 1 })
  }
  await entry(50, NO_CATEGORY, { description: 'Sample cash' })
  await category(30, 'Salary', { type: 'income' })
  await entry(60, 2000, { type: 'income', category_id: 30, description: 'Sample pay' })
  await entry(61, 1900, {
    type: 'income',
    category_id: 30,
    description: 'Sample pay',
    date: '2026-10-12',
  })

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
  setPeriod(monthPeriod(2026, 10))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
  history.replaceState(null, '', '#')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const el = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const parts = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-test-id="trace-drawer-breakdown"] li'))
const part = (name: string) => parts().find((row) => row.textContent?.startsWith(name))!
const textOf = (row: HTMLElement | null) => row?.textContent
/** The amount of a part, at the end of its line. */
const cents = (row: HTMLElement) =>
  Math.round(
    Number(/(-?)€([\d,.]+)$/.exec(row.textContent)!.slice(1).join('').replace(/,/g, '')) * 100
  )
/** The filter Transactions was opened with. */
const opened = () => Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1]))
const facts = () =>
  Array.from(document.querySelectorAll('[data-test-id="trace-drawer-scope"] > div')).map((row) =>
    Array.from(row.children, (cell) => cell.textContent)
  )

async function dashboard() {
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
}

async function analytics() {
  setPage('analytics')
  const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
  dispose = render(() => <Analytics />, host)
}

const shut = () => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(el('trace-drawer')).toBeNull()
}

/** Opens a figure once it is the amount given. */
async function openFigure(id: string, amount: string, at = id) {
  await vi.waitFor(
    () => {
      expect(el(at)?.textContent).toContain(amount)
    },
    { timeout: 10_000 }
  )
  el(id)!.click()
  await vi.waitFor(() => {
    expect(el('trace-drawer')).not.toBeNull()
  })
}

const ALL_SPENT = '€1,400.00'
const EVERY_CATEGORY = [
  'Rent57.1%€800.00',
  'Groceries17.2%€240.50',
  'Trips8.6%€120.00',
  'Clothes4.4%€61.00',
  'Uncategorized4.2%€59.00',
  'Eating out3.2%€45.25',
  'Fuel2.9%€40.00',
  'Books1.4%€20.00',
  'Gifts0.7%€10.00',
  'Stamps0.3%€4.25',
]

describe('Expenses on the Dashboard', () => {
  const open = () => openFigure('dashboard-trace-expenses', '€1,400', 'dashboard-metric-expenses')
  /** A category's bar on the "Where it went" card. */
  const whereItWent = (name: string) =>
    Array.from(el('dashboard-where-it-went')!.querySelectorAll('button')).find((bar) =>
      (bar.getAttribute('aria-label') ?? bar.textContent ?? '').includes(name)
    )!

  it("opens nothing while another month's figures are read: these are not that month's", async () => {
    await entry(72, 30, { category_id: 2, date: '2026-10-05' })
    await dashboard()
    await open()
    shut()
    const read = api.getDashboard.bind(api)
    let answer: () => void = () => {}
    const until = new Promise<void>((go) => (answer = go))
    vi.spyOn(api, 'getDashboard').mockImplementation(async (...args) => {
      await until
      return read(...args)
    })
    setPeriod(monthPeriod(2026, 9))
    await vi.waitFor(() => {
      expect(el('dashboard-metric-expenses')?.textContent).not.toContain('€1,400')
    })
    el('dashboard-trace-expenses')!.click()
    expect(el('trace-drawer')).toBeNull()
    whereItWent('Rent').click()
    expect(el('trace-drawer')).toBeNull()
    answer()
    await openFigure('dashboard-trace-expenses', '€30', 'dashboard-metric-expenses')
    expect(textOf(el('trace-drawer-days'))).toBe('October 2026')
    expect(textOf(el('trace-drawer-total'))).toBe('€30.00')
    expect(parts().map(textOf)).toEqual(['Groceries100.0%€30.00'])
  }, 60_000)

  it('lists every category with its share of the total, and they add up to it', async () => {
    await dashboard()
    await open()
    expect(textOf(el('trace-drawer-total'))).toBe(ALL_SPENT)
    expect(textOf(el('trace-drawer-days'))).toBe('November 2026')
    expect(parts().map(textOf)).toEqual(EVERY_CATEGORY)
    expect(parts().reduce((sum, row) => sum + cents(row), 0)).toBe(140_000)
  }, 60_000)

  it('opens a category by its name, and the entries without one as those', async () => {
    await dashboard()
    await open()
    part('Rent').querySelector('button')!.click()
    expect(opened()).toMatchObject({ category: 'Rent', type: 'expense', trace: 'Expenses: Rent' })
    await open()
    part('Uncategorized').querySelector('button')!.click()
    expect(opened()).toMatchObject({
      uncategorised: '1',
      type: 'expense',
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(opened()).not.toHaveProperty('category')
  }, 60_000)

  it("adds two profiles' categories of one name up, since the name opens both", async () => {
    await (
      await getDB()
    ).add('profiles', { id: 2, name: 'Sample Partner', created_at: '2026-01-01T00:00:00.000Z' })
    await category(20, 'Groceries', { profile_id: 2 })
    await entry(70, 100, { profile_id: 2, category_id: 20 })
    setProfiles([
      { id: 1, name: 'Sample Self' },
      { id: 2, name: 'Sample Partner' },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    await dashboard()
    await openFigure('dashboard-trace-expenses', '€1,500', 'dashboard-metric-expenses')
    expect(
      parts()
        .filter((row) => row.textContent?.startsWith('Groceries'))
        .map(textOf)
    ).toEqual(['Groceries22.7%€340.50'])
    expect(facts()).toEqual([['Profiles', 'Sample Self, Sample Partner']])
  }, 60_000)

  it('names the categories that stay out of totals, but not over the figure of one category', async () => {
    await category(21, 'Lent to friends', { exclude_from_totals: true })
    await entry(71, 500, { category_id: 21 })
    await dashboard()
    await open()
    expect(facts()).toEqual([['Not counted', 'Lent to friends']])
    shut()
    whereItWent('Trips').click()
    expect(textOf(el('trace-drawer-title'))).toBe('Trips')
    expect(textOf(el('trace-drawer-total'))).toBe('€120.00')
    expect(facts()).toEqual([['Share of all spending', '8.6%']])
  }, 60_000)
})

describe('Kept on the Dashboard', () => {
  it('is income less expenses, and each opens its entries', async () => {
    await dashboard()
    await openFigure('dashboard-trace-kept', '€600', 'dashboard-metric-balance')
    expect(textOf(el('trace-drawer-total'))).toBe('€600.00')
    expect(parts().map(textOf)).toEqual(['Income€2,000.00', 'Expenses-€1,400.00'])
    part('Expenses').querySelector('button')!.click()
    expect(opened()).toMatchObject({ type: 'expense', trace: 'Kept: Expenses' })
  }, 60_000)
})

describe('the figures on Analytics', () => {
  it('lists every category of Expenses to the cent, the entries without one too', async () => {
    await analytics()
    await openFigure('analytics-monthly-expense', '€1,400')
    expect(parts().map(textOf)).toEqual(EVERY_CATEGORY)
    expect(textOf(el('trace-drawer-title'))).toBe('Expenses')
    expect(textOf(el('trace-drawer-days'))).toBe('November 2026')
    expect(textOf(el('trace-drawer-total'))).toBe(ALL_SPENT)
    expect(parts().reduce((sum, row) => sum + cents(row), 0)).toBe(140_000)
    part('Uncategorized').querySelector('button')!.click()
    expect(opened()).toMatchObject({
      uncategorised: '1',
      from: '2026-11-01',
      to: '2026-11-30',
      trace: 'Expenses: Uncategorized',
    })
  }, 60_000)

  it('adds the entries without a category once their read is in, with the drawer open', async () => {
    const answer = holdBack(CASH_FLOW)
    await analytics()
    await openFigure('analytics-monthly-expense', '€1,400')
    // Until then the ranking's own list, which leaves them out.
    expect(parts().map(textOf)).toEqual(
      EVERY_CATEGORY.filter((row) => !row.startsWith('Uncategorized'))
    )
    answer()
    await vi.waitFor(() => {
      expect(parts().map(textOf)).toEqual(EVERY_CATEGORY)
    })
  }, 60_000)

  it("lists no other month's categories while its own are read", async () => {
    await entry(72, 30, { category_id: 2, date: '2026-10-05' })
    await analytics()
    await openFigure('analytics-monthly-expense', '€1,400')
    expect(parts().map(textOf)).toEqual(EVERY_CATEGORY)
    shut()
    const answer = holdBack(CASH_FLOW, RANKING)
    setPeriod(monthPeriod(2026, 9))
    await openFigure('analytics-monthly-expense', '€30')
    expect(textOf(el('trace-drawer-days'))).toBe('October 2026')
    expect(parts()).toEqual([])
    answer()
    await vi.waitFor(() => {
      expect(parts().map(textOf)).toEqual(['Groceries100.0%€30.00'])
    })
  }, 60_000)

  it('goes on with the page when it was opened while other days were read', async () => {
    await entry(73, 500, { type: 'income', category_id: 30, date: '2025-11-10' })
    // Its spending is read first, and the figures' row is there while the months are not.
    await entry(74, 20, { category_id: 2, date: '2025-11-10' })
    await analytics()
    await openFigure('analytics-monthly-income', '€2,000')
    shut()
    const answer = holdBack(MONTHS)
    setPeriod(yearPeriod(2025))
    await vi.waitFor(() => {
      expect(textOf(el('analytics-monthly-income'))).toContain('Income (2025)')
    })
    el('analytics-monthly-income')!.click()
    expect(textOf(el('trace-drawer-days'))).toBe('2025')
    expect(textOf(el('trace-drawer-total'))).not.toBe('€500.00')
    answer()
    await vi.waitFor(() => {
      expect(textOf(el('analytics-monthly-income'))).toContain('€500')
    })
    expect(textOf(el('trace-drawer-total'))).toBe('€500.00')
  }, 60_000)

  it("lists a year's income by month, and each month opens its own", async () => {
    setPeriod(yearPeriod(2026))
    await analytics()
    await openFigure('analytics-monthly-income', '€3,900')
    expect(textOf(el('trace-drawer-total'))).toBe('€3,900.00')
    expect(facts()).toEqual([
      ['Monthly average over 12 months', '€325'],
      ['Counted up to', '15 Dec 2026'],
    ])
    expect(parts().map(textOf)).toEqual(['October 2026€1,900.00', 'November 2026€2,000.00'])
    part('October').querySelector('button')!.click()
    expect(opened()).toMatchObject({
      type: 'income',
      from: '2026-10-01',
      to: '2026-10-31',
      trace: 'Income: October 2026',
    })
  }, 60_000)

  it('does not say the income of one month twice', async () => {
    await analytics()
    await openFigure('analytics-monthly-income', '€2,000')
    expect(textOf(el('trace-drawer-total'))).toBe('€2,000.00')
    expect(parts()).toEqual([])
  }, 60_000)

  it('names every category that stays out of totals, over income as over expenses', async () => {
    await category(21, 'Lent to friends', { exclude_from_totals: true })
    await category(22, 'Borrowed', { type: 'income', exclude_from_totals: true })
    // Another profile's of the same name reads as this one.
    await category(23, 'Borrowed', { type: 'income', exclude_from_totals: true })
    await analytics()
    await openFigure('analytics-monthly-income', '€2,000')
    await vi.waitFor(() => {
      expect(facts()).toEqual([['Not counted', 'Borrowed, Lent to friends']])
    })
  }, 60_000)

  it('says how the savings rate is made, which its two amounts do not', async () => {
    await analytics()
    await openFigure('analytics-monthly-savings', '30.0%')
    expect(textOf(el('trace-drawer-total'))).toBe('30.0%')
    expect(textOf(el('trace-drawer-formula'))).toBe('Kept divided by income')
    expect(parts().map(textOf)).toEqual(['Kept€600.00', 'Income€2,000.00'])
    // The figure's name and its days are what its entries are called in Transactions.
    el('trace-drawer-open-transactions')!.click()
    expect(opened()).toMatchObject({ trace: 'Savings rate (November 2026)' })
  }, 60_000)
})
