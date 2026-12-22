/**
 * Net worth's info panel on the Dashboard. Net worth is a sum of account balances, but the panel
 * listed the largest transactions of all time as "Top contributing transactions", five salaries
 * on the example data, under "Formula", "Active data scope" and "Inputs". It now lists each
 * account with its balance, under plain headings. Invented accounts and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'

const ACCOUNTS = [
  { id: 1, name: 'Sample Current', type: 'giro', currency: 'EUR', balance: 1200.5, profile_id: 2 },
  { id: 2, name: 'Sample Savings', type: 'savings', currency: 'EUR', balance: 8000, profile_id: 2 },
  { id: 3, name: 'Sample Card', type: 'credit', currency: 'EUR', balance: -300, profile_id: 2 },
]

/** What GET /api/accounts answers next: the accounts, or a failure. */
const accountsRead = vi.hoisted(() => ({ fail: false, balance: 8900.5 }))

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
    getNetWorth: async () => ({ totalNetWorth: 8900.5, timeline: [] }),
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
  it('lists each account and its balance, under plain headings, and no transactions', async () => {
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
    const headings = Array.from(drawer.querySelectorAll('h3')).map((h) => squash(h.textContent))
    expect(headings).toEqual(['Worked out as', 'What it covers', 'Breakdown'])
    expect(squash(drawer.textContent)).not.toMatch(
      /Calculation trace|Formula|Inputs|Top contributing/
    )
    expect(drawer.querySelector('[data-test-id="trace-drawer-contributors"]')).toBeNull()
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
      drawer.querySelectorAll('[data-test-id="trace-drawer-breakdown"] > div > *')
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
})
