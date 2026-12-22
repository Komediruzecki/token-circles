/**
 * "Count your loans in net worth?" above the Summary, and the line under net worth's change.
 * Built on the harness of dashboardNetWorthPanel.test.tsx. Net worth is a sum of account balances, but the panel
 * listed the largest transactions of all time as "Top contributing transactions", five salaries
 * on the example data, under "Formula", "Active data scope" and "Inputs". It now lists each
 * account with its balance, under plain headings. Invented accounts and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { invalidateForRequest } from '../../core/dataVersions'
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
  puts: [] as { url: string; body: unknown; profileId?: number }[],
  failPutAfter: null as number | null,
  dashboardReads: 0,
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
    getDashboard: async () => (
      accountsRead.dashboardReads++,
      {
        totalIncome: 3000,
        totalExpenses: 120,
        balance: accountsRead.balance,
        ...(accountsRead.dashboardParts ? { netWorth: accountsRead.dashboardParts } : {}),
        incomeByCategory: [],
        expenseByCategory: [],
        recentTransactions: [],
        upcomingBills: [],
      }
    ),
    getDashboardCharts: async () => ({
      byCategory: [],
      monthly: [],
      cashFlow: [],
      currency: 'EUR',
    }),
    getNetWorth: async () => {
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
    apiPut: vi.fn(async (url: string, body: unknown, row?: { profileId?: number }) => {
      if (
        accountsRead.failPutAfter !== null &&
        accountsRead.puts.length >= accountsRead.failPutAfter
      ) {
        throw new Error('offline')
      }
      accountsRead.puts.push({ url, body, profileId: row?.profileId })
      const parts = accountsRead.dashboardParts as { unanswered: { id: number }[] }
      accountsRead.dashboardParts = {
        ...parts,
        unanswered: parts.unanswered.filter((loan) => `/api/loans/${loan.id}` !== url),
      }
      // What apiFetch does with a write that went through: the pages that follow it read again.
      invalidateForRequest(url, 'PUT', true, undefined, row?.profileId)
      return { ok: true }
    }),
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
  accountsRead.puts = []
  accountsRead.failPutAfter = null
  accountsRead.dashboardReads = 0
  localStorage.removeItem('dashboard_net_worth_ask_closed')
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

const UNANSWERED = {
  money: 45756.4,
  property: 0,
  loans: 0,
  leftOut: 172343.48,
  unanswered: [
    { id: 11, name: 'Sample Home Loan', owed: 170009.75, profile_id: 2 },
    { id: 12, name: 'Sample Car Loan', owed: 2333.73, profile_id: 2 },
  ],
}

async function openDashboard() {
  localStorage.setItem('dashboard_focus', 'overview')
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await settle()
}

const ask = () => host.querySelector('[data-test-id="net-worth-ask"]')
const line = () => host.querySelector<HTMLElement>('[data-test-id="summary-networth-parts"]')

describe('the question about loans', () => {
  it('lists each loan not answered yet with what it owes, and the line says they are left out', async () => {
    accountsRead.balance = 45756.4
    accountsRead.dashboardParts = UNANSWERED
    await openDashboard()
    expect(ask()).not.toBeNull()
    expect(squash(ask()?.textContent)).toContain('Count your loans in net worth?')
    expect(
      Array.from(host.querySelectorAll('[data-test-id="net-worth-ask-loan"]')).map((li) =>
        squash(li.textContent)
      )
    ).toEqual(['Sample Home Loan\u2212€170,010', 'Sample Car Loan\u2212€2,334'])
    expect(squash(line()?.textContent)).toBe('Loans of €172,343 not counted')
    expect(line()?.tagName).toBe('BUTTON')
  })

  it('counts them in their own profile, and folds away', async () => {
    accountsRead.dashboardParts = UNANSWERED
    await openDashboard()
    const before = accountsRead.dashboardReads
    host.querySelector<HTMLButtonElement>('[data-test-id="net-worth-ask-count"]')!.click()
    await settle()
    expect(accountsRead.puts).toEqual([
      { url: '/api/loans/11', body: { in_net_worth: 1 }, profileId: 2 },
      { url: '/api/loans/12', body: { in_net_worth: 1 }, profileId: 2 },
    ])
    await vi.waitFor(() => {
      expect(ask()).toBeNull()
    })
    // Two loans, one read of the Dashboard.
    expect(accountsRead.dashboardReads).toBe(before + 1)
  })

  it('stays closed once closed, and the line under the figure asks again', async () => {
    accountsRead.dashboardParts = UNANSWERED
    await openDashboard()
    host.querySelector<HTMLButtonElement>('[data-test-id="net-worth-ask-close"]')!.click()
    await settle()
    expect(ask()).toBeNull()
    expect(accountsRead.puts).toEqual([])
    // Closed for these profiles on this device: a new visit does not ask again.
    dispose?.()
    await openDashboard()
    expect(ask()).toBeNull()
    expect(squash(line()?.textContent)).toBe('Loans of €172,343 not counted')
    line()!.click()
    await settle()
    expect(ask()).not.toBeNull()
  })

  it('never asks on an example profile', async () => {
    setProfiles([{ id: 2, name: 'Example High Income' }] as never)
    setCurrentProfile({ id: 2, name: 'Example High Income' } as never)
    accountsRead.dashboardParts = UNANSWERED
    await openDashboard()
    expect(ask()).toBeNull()
    expect(line()?.tagName).toBe('SPAN')
  })

  it('shows no line and no question for a figure that is money alone', async () => {
    accountsRead.dashboardParts = { ...UNANSWERED, leftOut: 0, unanswered: [] }
    await openDashboard()
    expect(ask()).toBeNull()
    expect(line()).toBeNull()
  })
})

describe('the question, by who may answer each loan', () => {
  const twoProfiles = {
    ...UNANSWERED,
    unanswered: [
      { id: 11, name: 'Sample Home Loan', owed: 170009.75, profile_id: 2 },
      { id: 21, name: 'Sample Van Loan', owed: 9000, profile_id: 5 },
    ],
  }

  it('asks only about the loans of a profile this person may change', async () => {
    setProfiles([
      { id: 2, name: 'Me' },
      { id: 5, name: 'Robin Sample', visibility: 'household_view', is_owner: false },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 5]))
    accountsRead.dashboardParts = twoProfiles
    await openDashboard()
    expect(
      Array.from(host.querySelectorAll('[data-test-id="net-worth-ask-loan"]')).map((li) =>
        squash(li.textContent)
      )
    ).toEqual(['Sample Home Loan\u2212€170,010'])
    expect(squash(ask()?.textContent)).toContain('Count your loan in net worth?')
    host.querySelector<HTMLButtonElement>('[data-test-id="net-worth-ask-count"]')!.click()
    await settle()
    expect(accountsRead.puts.map((put) => put.url)).toEqual(['/api/loans/11'])
  })

  it("asks about one's own loans while a view-only profile is the active one", async () => {
    setProfiles([
      { id: 5, name: 'Robin Sample', visibility: 'household_view', is_owner: false },
      { id: 2, name: 'Me' },
    ] as never)
    setCurrentProfile({
      id: 5,
      name: 'Robin Sample',
      visibility: 'household_view',
      is_owner: false,
    } as never)
    localStorage.setItem('currentProfileId', '5')
    localStorage.setItem('selectedProfileIds', JSON.stringify([5, 2]))
    accountsRead.dashboardParts = twoProfiles
    await openDashboard()
    expect(
      Array.from(host.querySelectorAll('[data-test-id="net-worth-ask-loan"]')).map((li) =>
        squash(li.textContent)
      )
    ).toEqual(['Sample Home Loan\u2212€170,010'])
  })

  it('cannot be asked again by a press when no loan left is one this person may answer', async () => {
    setProfiles([
      { id: 2, name: 'Me' },
      { id: 5, name: 'Robin Sample', visibility: 'household_view', is_owner: false },
    ] as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([2, 5]))
    accountsRead.dashboardParts = { ...twoProfiles, unanswered: [twoProfiles.unanswered[1]] }
    await openDashboard()
    expect(ask()).toBeNull()
    expect(line()?.tagName).toBe('SPAN')
  })

  it('reads the figure again when counting stops halfway, and keeps the loans still open', async () => {
    accountsRead.dashboardParts = UNANSWERED
    accountsRead.failPutAfter = 1
    await openDashboard()
    const before = accountsRead.dashboardReads
    host.querySelector<HTMLButtonElement>('[data-test-id="net-worth-ask-count"]')!.click()
    await settle()
    expect(accountsRead.puts.map((put) => put.url)).toEqual(['/api/loans/11'])
    expect(accountsRead.dashboardReads).toBe(before + 1)
    expect(host.querySelector('[data-test-id="net-worth-ask-error"]')).not.toBeNull()
    expect(
      Array.from(host.querySelectorAll('[data-test-id="net-worth-ask-loan"]')).map((li) =>
        squash(li.textContent)
      )
    ).toEqual(['Sample Car Loan\u2212€2,334'])
    expect(squash(host.querySelector('[data-test-id="net-worth-ask-count"]')?.textContent)).toBe(
      'Count it'
    )
  })
})
