/**
 * The Dashboard is built from separate reads, and every one of them has to follow the writes that
 * change it: from any page, and on resume.
 *
 * All of them once tracked the profile alone. A transaction saved on Transactions left the totals,
 * the charts and the budget cards showing the old figures until a reload, and resume revalidation
 * (#573) refreshed none of them. Some readers were not even gated on visibility: they refetched on
 * a profile switch while the Dashboard was hidden, or loaded once per session and never again.
 *
 * On the redesigned Dashboard (features/dashboardRedesign) each preset mounts its own readers:
 * Overview the totals, charts, spending heatmap and tags; Spending the month's budgets;
 * Subscriptions the bills and recurring rules; Wealth the accounts and holdings. Each reader
 * tracks the entities its endpoint reads, so a write moves exactly the cards it changes, once
 * each: never twice for a write that bumps two counters a reader follows.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setPage } from '../../core/appStore'
import {
  __resetDataVersionsForTest,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
} from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'

type Focus = 'overview' | 'spending' | 'subscriptions' | 'wealth'

/** Every read, by the URL the raw helpers were asked for or the typed method that was called. */
let reads: string[] = []
const readsOf = (key: string) => reads.filter((url) => url === key || url.startsWith(`${key}?`))

function rawRead(url: string): unknown {
  reads.push(url)
  const path = url.split('?')[0]
  if (path === '/api/analytics/daily-heatmap') return { dates: {} }
  if (path === '/api/budgets/alerts') return { alerts: [] }
  return []
}

/** The typed client methods the Dashboard calls, counted under their own names. */
const typed: Record<string, (...args: unknown[]) => Promise<unknown>> = {
  getDashboard: async () => {
    reads.push('api.getDashboard')
    return {
      totalIncome: 0,
      totalExpenses: 0,
      balance: 0,
      incomeByCategory: [],
      expenseByCategory: [],
      recentTransactions: [],
      upcomingBills: [],
    }
  },
  getDashboardCharts: async () => {
    reads.push('api.getDashboardCharts')
    return { byCategory: [], monthly: [], cashFlow: [], currency: 'EUR' }
  },
  getNetWorth: async () => {
    reads.push('api.getNetWorth')
    return { totalNetWorth: 0, timeline: [] }
  },
  getTags: async () => {
    reads.push('api.getTags')
    return []
  },
  getRecurring: async () => {
    reads.push('api.getRecurring')
    return []
  },
  getAccounts: async () => {
    reads.push('api.getAccounts')
    return []
  },
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => rawRead(url)),
    apiHouseholdGet: vi.fn(async (url: string) => rawRead(url)),
    showToast: vi.fn(),
    toast: vi.fn(),
    // Anything else the page asks the typed client for gets an empty list.
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})

// The circles' store (Your next step and the savings gauge) reads settings and holdings of its own,
// and follows its writes in guidanceStore.test.ts. Left out here, so the counts are the cards'.
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading the page module is the slow part of a mount. Done once up front, so a loaded machine
// cannot push the first test past its timeout: a mount that outlives its test keeps counting
// reads into the next one.
beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  reads = []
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.removeItem('dashboard_focus')
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

async function mountDashboard(focus: Focus) {
  localStorage.setItem('dashboard_focus', focus)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await settle()
}

const READERS: { reader: string; focus: Focus; key: string; follows: string[] }[] = [
  {
    reader: 'the totals (Overview)',
    focus: 'overview',
    key: 'api.getDashboard',
    follows: ['dashboard', 'accounts'],
  },
  {
    reader: 'the net worth history (Overview)',
    focus: 'overview',
    key: 'api.getNetWorth',
    follows: ['dashboard', 'accounts'],
  },
  {
    reader: 'the spending heatmap (Overview)',
    focus: 'overview',
    key: '/api/analytics/daily-heatmap',
    follows: ['analytics'],
  },
  { reader: 'the tag filter (Overview)', focus: 'overview', key: 'api.getTags', follows: ['tags'] },
  {
    reader: 'the budget orbit (Spending)',
    focus: 'spending',
    key: '/api/budgets/summary',
    follows: ['budgets'],
  },
  {
    reader: 'the recurring items (Subscriptions)',
    focus: 'subscriptions',
    key: 'api.getRecurring',
    // Categories too: its table shows each rule's category name, and its bars group by it.
    follows: ['recurring', 'bills', 'categories'],
  },
  {
    reader: 'the accounts (Wealth)',
    focus: 'wealth',
    key: 'api.getAccounts',
    follows: ['accounts'],
  },
  {
    reader: 'the holdings (Wealth)',
    focus: 'wealth',
    key: '/api/portfolio/holdings',
    follows: ['portfolio'],
  },
]

describe.each(READERS)('$reader', ({ focus, key, follows }) => {
  it('reads once on mount', async () => {
    await mountDashboard(focus)
    expect(readsOf(key)).toHaveLength(1)
  })

  it.each(follows)('refetches once when %s is written elsewhere', async (tag) => {
    await mountDashboard(focus)
    invalidateEntity(tag)
    await settle()
    expect(readsOf(key)).toHaveLength(2)
  })

  it('refetches once when the app resumes', async () => {
    await mountDashboard(focus)
    invalidateAllEntities()
    await settle()
    expect(readsOf(key)).toHaveLength(2)
  })

  it('defers while the Dashboard is hidden and refetches once on the next show', async () => {
    await mountDashboard(focus)
    setPage('transactions')
    await flush()
    for (const tag of follows) invalidateEntity(tag)
    invalidateAllEntities()
    await settle()
    expect(readsOf(key)).toHaveLength(1)

    setPage('dashboard')
    await settle()
    expect(readsOf(key)).toHaveLength(2)
  })

  it('defers a profile switch while the Dashboard is hidden, and refetches once on the next show', async () => {
    await mountDashboard(focus)
    setPage('transactions')
    await flush()
    bumpProfileVersion()
    await settle()
    expect(readsOf(key)).toHaveLength(1)

    setPage('dashboard')
    await settle()
    expect(readsOf(key)).toHaveLength(2)
  })
})

describe('a transaction saved on another page', () => {
  // One POST bumps transactions, accounts, dashboard, analytics, budgets and reports together.
  const saveTransaction = () => {
    invalidateForRequest('/api/transactions', 'POST', true)
  }

  it('refreshes the Overview totals, history and heatmap once each, and leaves the tags alone', async () => {
    await mountDashboard('overview')
    saveTransaction()
    await settle()

    expect(readsOf('api.getDashboard')).toHaveLength(2)
    expect(readsOf('api.getDashboardCharts')).toHaveLength(2)
    expect(readsOf('api.getNetWorth')).toHaveLength(2)
    expect(readsOf('/api/analytics/daily-heatmap')).toHaveLength(2)
    expect(readsOf('api.getTags')).toHaveLength(1)
  })

  it('refreshes the budget orbit on Spending', async () => {
    await mountDashboard('spending')
    saveTransaction()
    await settle()
    expect(readsOf('/api/budgets/summary')).toHaveLength(2)
  })

  it('refreshes the accounts on Wealth and leaves the holdings alone', async () => {
    await mountDashboard('wealth')
    saveTransaction()
    await settle()
    expect(readsOf('api.getAccounts')).toHaveLength(2)
    expect(readsOf('/api/portfolio/holdings')).toHaveLength(1)
  })

  it('leaves the recurring items on Subscriptions alone', async () => {
    await mountDashboard('subscriptions')
    saveTransaction()
    await settle()
    expect(readsOf('api.getRecurring')).toHaveLength(1)
  })
})
