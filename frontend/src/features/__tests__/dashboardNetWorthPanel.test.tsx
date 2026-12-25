/**
 * Net worth's info panel on the Dashboard. Net worth is a sum of account balances, but the panel
 * listed the largest transactions of all time as "Top contributing transactions", five salaries
 * on the example data, under "Formula", "Active data scope" and "Inputs". It now lists each
 * account with its balance under the total. Invented accounts and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'

const ACCOUNTS = [
  { id: 1, name: 'Sample Current', type: 'giro', currency: 'EUR', balance: 1200.5, profile_id: 2 },
  { id: 2, name: 'Sample Savings', type: 'savings', currency: 'EUR', balance: 8000, profile_id: 2 },
  { id: 3, name: 'Sample Card', type: 'credit', currency: 'EUR', balance: -300, profile_id: 2 },
]

/**
 * What GET /api/dashboard/net-worth answers next: the accounts and the parts, or a failure. The
 * panel reads its rows there, beside the parts they add up to.
 */
const accountsRead = vi.hoisted(() => ({
  fail: false,
  balance: 8900.5,
  extra: {} as Record<string, unknown>,
  dashboardParts: undefined as unknown,
  dataScope: undefined as unknown,
  /** The accounts come once this does. */
  wait: undefined as Promise<void> | undefined,
}))

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const empty = async (url: string) => {
    const path = url.split('?')[0]
    if (path === '/api/accounts') {
      if (accountsRead.fail) throw new Error('offline')
      return ACCOUNTS
    }
    if (path === '/api/analytics/daily-heatmap') return { dates: {} }
    if (path === '/api/budgets/alerts') return { alerts: [] }
    return []
  }
  const typed: Record<string, () => Promise<unknown>> = {
    getDashboard: async () => ({
      totalIncome: 3000,
      totalExpenses: 120,
      balance: accountsRead.balance,
      ...(accountsRead.dashboardParts ? { netWorth: accountsRead.dashboardParts } : {}),
      ...(accountsRead.dataScope ? { dataScope: accountsRead.dataScope } : {}),
      incomeByCategory: [],
      expenseByCategory: [],
      recentTransactions: [],
      upcomingBills: [],
    }),
    getDashboardCharts: async () => ({
      byCategory: [],
      monthly: [],
      cashFlow: [],
      currency: 'EUR',
    }),
    getNetWorth: async () => {
      if (accountsRead.wait) await accountsRead.wait
      if (accountsRead.fail) throw new Error('offline')
      return {
        totalNetWorth: accountsRead.balance,
        timeline: [],
        accounts: ACCOUNTS,
        ...accountsRead.extra,
      }
    },
  }
  return {
    ...original,
    apiGet: vi.fn(empty),
    apiHouseholdGet: vi.fn(empty),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined
const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 4; i++) await flush()
}

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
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
  setPeriod({ mode: 'month', year: 2026, month: 8 })
  setProfiles([{ id: 2, name: 'Me' }] as never)
  setCurrentProfile({ id: 2, name: 'Me' } as never)
  localStorage.setItem('currentProfileId', '2')
  localStorage.setItem('localCurrency', 'EUR')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  accountsRead.fail = false
  accountsRead.balance = 8900.5
  accountsRead.extra = {}
  accountsRead.dashboardParts = undefined
  accountsRead.dataScope = undefined
  accountsRead.wait = undefined
  localStorage.removeItem('selectedProfileIds')
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.removeItem('dashboard_focus')
  history.replaceState(null, '', '#')
  localStorage.removeItem('currentProfileId')
  setProfiles([])
  setCurrentProfile(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

describe("Net worth's info panel", () => {
  it('shows the total, then each account and its balance, and no transactions', async () => {
    localStorage.setItem('dashboard_focus', 'overview')
    setPage('dashboard')
    const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
    dispose = render(() => <Dashboard />, host)
    await settle()
    const opener = host.querySelector<HTMLButtonElement>(
      '[data-test-id="dashboard-trace-networth"]'
    )
    expect(opener, 'the Summary offers the Net worth panel').not.toBeNull()
    opener!.click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-id="trace-drawer-breakdown"]')).not.toBeNull()
    })
    const drawer = document.querySelector<HTMLElement>('[data-test-id="trace-drawer"]')!
    const rows = Array.from(
      drawer.querySelectorAll('[data-test-id="trace-drawer-breakdown"] button')
    ).map((r) => squash(r.textContent))
    expect(rows).toEqual([
      'Sample Savings€8,000.00',
      'Sample Current€1,200.50',
      'Sample Card-€300.00',
    ])
    // The total and its accounts, and nothing else.
    expect(squash(drawer.textContent)).toBe(`Net worthToday€8,900.50${rows.join('')}`)
    expect(drawer.querySelector('[data-test-id="trace-drawer-contributors"]')).toBeNull()
    expect(drawer.querySelector('[data-test-id="trace-drawer-open-transactions"]')).toBeNull()
  })

  it('leaves no category out: a balance is what the account holds, whatever its entries are', async () => {
    accountsRead.dataScope = {
      includeExcluded: false,
      excludedCategories: [
        {
          id: 4,
          name: 'Sample Loans',
          type: 'expense',
          income: 0,
          expense: 50,
          total: 50,
          count: 1,
        },
      ],
      excludedIncome: 0,
      excludedExpense: 50,
      excludedCount: 1,
    }
    const drawer = await openPanel()
    await vi.waitFor(() => {
      expect(drawer.querySelector('[data-test-id="trace-drawer-breakdown"]')).not.toBeNull()
    })
    expect(squash(drawer.textContent)).not.toContain('Not counted')
    // An account's row opens all of its entries, the ones of that category too.
    drawer
      .querySelector<HTMLButtonElement>('[data-test-id="trace-drawer-breakdown"] button')!
      .click()
    const opened = new URLSearchParams(window.location.hash.split('?')[1])
    expect(Object.fromEntries(opened)).toEqual({
      period: 'all',
      accountId: '2',
      trace: 'Net worth: Sample Savings',
    })
  })

  it('says it loads the accounts, and keeps to the drawer it was opened for', async () => {
    let answer: () => void = () => {}
    accountsRead.wait = new Promise((go) => (answer = go))
    const drawer = await openPanel()
    expect(squash(drawer.textContent)).toBe('Net worthToday€8,900.50Loading the accounts…')
    // Another figure is opened before the accounts are in: they do not take its place.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-trace-income"]')!.click()
    answer()
    await settle()
    expect(document.querySelector('[data-test-id="trace-drawer-title"]')?.textContent).toBe(
      'Income'
    )
    expect(document.querySelector('[data-test-id="trace-drawer-breakdown"]')).toBeNull()
  })

  async function openPanel(): Promise<HTMLElement> {
    localStorage.setItem('dashboard_focus', 'overview')
    setPage('dashboard')
    const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
    dispose = render(() => <Dashboard />, host)
    await settle()
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-trace-networth"]')!.click()
    await settle()
    return document.querySelector<HTMLElement>('[data-test-id="trace-drawer"]')!
  }

  it('adds one row for the profiles shared as Totals only, so the rows add up to the total', async () => {
    // Robin's profile is shared as Totals only: 2,000.00 of the total, and no account listed.
    setProfiles([
      { id: 2, name: 'Me' },
      { id: 5, name: 'Robin Sample', visibility: 'household_summary', is_owner: false },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 5]))
    accountsRead.balance = 10900.5
    const drawer = await openPanel()
    await vi.waitFor(() => {
      expect(drawer.querySelector('[data-test-id="trace-drawer-breakdown"]')).not.toBeNull()
    })
    const rows = Array.from(
      drawer.querySelectorAll('[data-test-id="trace-drawer-breakdown"] li')
    ).map((r) => squash(r.textContent))
    expect(rows.at(-1)).toBe('Robin Sample · Totals only€2,000.00')
  })

  it('says so in one line when the accounts cannot be read', async () => {
    accountsRead.fail = true
    const drawer = await openPanel()
    await vi.waitFor(() => {
      expect(squash(drawer.textContent)).toContain("Couldn't load the accounts.")
    })
    expect(drawer.querySelector('[data-test-id="trace-drawer-breakdown"]')).toBeNull()
  })

  it('lists money, property and loans with their sums when the figure holds more than money', async () => {
    // 8,900.50 of money, a flat worth 200,000 with 150,000 still owed on it, a car loan of 2,333.73.
    accountsRead.balance = 56566.77
    accountsRead.dashboardParts = {
      money: 8900.5,
      property: 200000,
      loans: 152333.73,
      leftOut: 0,
      unanswered: [],
    }
    accountsRead.extra = {
      money: 8900.5,
      property: 200000,
      loans: 152333.73,
      leftOut: 0,
      accounts: [
        ...ACCOUNTS,
        { id: 9, name: 'Sample Flat', type: 'property', currency: 'EUR', balance: 200000 },
      ],
      propertyLines: [
        { id: 9, name: 'Sample Flat', value: 200000, counts: true, owed: 150000, yours: 50000 },
      ],
      loanLines: [
        {
          id: 1,
          name: 'Sample Home Loan',
          owed: 150000,
          status: 'counted',
          property_account_id: 9,
        },
        {
          id: 2,
          name: 'Sample Car Loan',
          owed: 2333.73,
          status: 'counted',
          property_account_id: null,
        },
      ],
      asksForHome: false,
    }
    const drawer = await openPanel()
    await vi.waitFor(() => {
      expect(drawer.querySelector('[data-test-id="trace-drawer-group-loans"]')).not.toBeNull()
    })
    expect(squash(drawer.querySelector('[data-test-id="trace-drawer-title"]')?.textContent)).toBe(
      'Net worth'
    )
    // The three sums under it add up to it: the loans' has the minus it is counted with.
    expect(squash(drawer.querySelector('[data-test-id="trace-drawer-total"]')?.textContent)).toBe(
      '€56,566.77'
    )
    const text = (name: string) =>
      squash(drawer.querySelector(`[data-test-id="trace-drawer-group-${name}"]`)?.textContent)
    expect(text('money')).toBe(
      'Money€8,900.50Sample Savings€8,000.00Sample Current€1,200.50Sample Card-€300.00'
    )
    expect(text('property')).toBe('Property€200,000.00Sample Flat€50,000.00 of it yours€200,000.00')
    expect(text('loans')).toBe(
      'Loans\u2212€152,333.73Sample Home Loan\u2212€150,000.00Sample Car Loan\u2212€2,333.73'
    )
    // No list of plain accounts beside the parts.
    expect(drawer.querySelector('[data-test-id="trace-drawer-breakdown"]')).toBeNull()
  })

  it("names a Totals only profile's part in each list it is in, so each adds up", async () => {
    setProfiles([
      { id: 2, name: 'Me' },
      { id: 5, name: 'Robin Sample', visibility: 'household_summary', is_owner: false },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 5]))
    // Robin's 1,000 of money and 90,000 of property, less the 60,000 Robin's loan owes.
    accountsRead.balance = 39900.5
    accountsRead.extra = {
      money: 9900.5,
      property: 90000,
      loans: 60000,
      leftOut: 0,
      propertyLines: [],
      loanLines: [],
      asksForHome: false,
    }
    const drawer = await openPanel()
    await vi.waitFor(() => {
      expect(drawer.querySelector('[data-test-id="trace-drawer-group-loans"]')).not.toBeNull()
    })
    const text = (name: string) =>
      squash(drawer.querySelector(`[data-test-id="trace-drawer-group-${name}"]`)?.textContent)
    expect(text('money')).toContain('Robin Sample · Totals only€1,000.00')
    expect(text('property')).toBe('Property€90,000.00Robin Sample · Totals only€90,000.00')
    expect(text('loans')).toBe('Loans\u2212€60,000.00Robin Sample · Totals only\u2212€60,000.00')
  })

  it("never shows another profile's rows after a switch whose read fails", async () => {
    accountsRead.balance = 56566.77
    accountsRead.extra = {
      money: 8900.5,
      property: 200000,
      loans: 152333.73,
      leftOut: 0,
      propertyLines: [
        { id: 9, name: 'Sample Flat', value: 200000, counts: true, owed: 150000, yours: 50000 },
      ],
      loanLines: [],
      asksForHome: false,
    }
    localStorage.setItem('dashboard_focus', 'overview')
    setPage('dashboard')
    const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
    dispose = render(() => <Dashboard />, host)
    await settle()
    // Another profile, whose net worth cannot be read.
    accountsRead.fail = true
    setProfiles([
      { id: 2, name: 'Me' },
      { id: 3, name: 'Sample Other' },
    ] as never)
    setCurrentProfile({ id: 3, name: 'Sample Other' } as never)
    localStorage.setItem('currentProfileId', '3')
    bumpProfileVersion()
    await settle()
    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-trace-networth"]')!.click()
    await settle()
    const drawer = document.querySelector<HTMLElement>('[data-test-id="trace-drawer"]')!
    await vi.waitFor(() => {
      expect(squash(drawer.textContent)).toContain("Couldn't load the accounts.")
    })
    expect(squash(drawer.textContent)).not.toContain('Sample Flat')
    expect(squash(drawer.textContent)).not.toContain('Sample Savings')
  })
})
