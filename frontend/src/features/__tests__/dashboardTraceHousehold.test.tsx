/**
 * The trace drawer's Open in Transactions, on a Dashboard that adds up a household.
 *
 * With more than one profile selected, the Dashboard's sums net out the transfers between them, so
 * the drawer opens Transactions with them netted too (netTransfers). The selection lives in
 * localStorage, which nothing tracks: Settings and the sidebar store a new one and bump the profile
 * version. An open drawer follows that bump at once. It used to follow only when the Dashboard's
 * reload for the new selection landed, so until then (or for good, when that reload failed) it
 * opened Transactions scoped to the old selection.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../core/api'
import { bumpProfileVersion, setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const empty = async (url: string) => {
    const path = url.split('?')[0]
    if (path === '/api/analytics/daily-heatmap') return { dates: {} }
    if (path === '/api/budgets/alerts') return { alerts: [] }
    return []
  }
  const typed: Record<string, () => Promise<unknown>> = {
    getDashboard: async () => ({
      totalIncome: 0,
      totalExpenses: 120,
      balance: 0,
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
    getNetWorth: async () => ({ totalNetWorth: 0, timeline: [] }),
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
  await flush()
  await flush()
  await flush()
}

// Loading the page module is the slow part of a mount: once, up front.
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
  setProfiles([
    { id: 2, name: 'Holiday house' },
    { id: 3, name: 'Side business' },
  ] as never)
  setCurrentProfile({ id: 2, name: 'Holiday house' } as never)
  localStorage.setItem('currentProfileId', '2')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.removeItem('dashboard_focus')
  history.replaceState(null, '', '#')
  localStorage.removeItem('currentProfileId')
  localStorage.removeItem('selectedProfileIds')
  setProfiles([])
  setCurrentProfile(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openExpensesTrace(selection: number[]) {
  localStorage.setItem('selectedProfileIds', JSON.stringify(selection))
  localStorage.setItem('dashboard_focus', 'overview')
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await settle()
  const opener = host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-trace-expenses"]')
  expect(opener, 'the Summary offers the Expenses trace').not.toBeNull()
  opener!.click()
  await settle()
}

/** Settings or the sidebar changes the selection while the Dashboard's reload never lands. */
async function selectWhileTheReloadIsOnItsWay(selection: number[]) {
  const reload = vi.spyOn(api, 'getDashboard').mockImplementation(() => new Promise(() => {}))
  localStorage.setItem('selectedProfileIds', JSON.stringify(selection))
  bumpProfileVersion()
  await settle()
  expect(reload, 'the bump reloads the Dashboard').toHaveBeenCalled()
}

/** Opens Transactions from the drawer and reads back the filter it was opened with. */
function openInTransactions(): URLSearchParams {
  const cta = document.querySelector<HTMLButtonElement>(
    '[data-test-id="trace-drawer-open-transactions"]'
  )
  expect(cta, 'the drawer offers Open in Transactions').not.toBeNull()
  cta!.click()
  const hash = window.location.hash
  expect(hash.startsWith('#transactions')).toBe(true)
  return new URLSearchParams(hash.slice(hash.indexOf('?') + 1))
}

describe("the trace drawer's Open in Transactions follows the household selection", () => {
  it('leaves transfers as they are while the Dashboard shows one profile', async () => {
    await openExpensesTrace([2])
    expect(openInTransactions().get('netTransfers')).toBeNull()
  })

  it('nets them as soon as a second profile joins, before the reload lands', async () => {
    await openExpensesTrace([2])
    await selectWhileTheReloadIsOnItsWay([2, 3])
    expect(openInTransactions().get('netTransfers')).toBe('1')
  })

  it('stops netting them as soon as the selection is one profile again', async () => {
    await openExpensesTrace([2, 3])
    await selectWhileTheReloadIsOnItsWay([2])
    expect(openInTransactions().get('netTransfers')).toBeNull()
  })
})
