/**
 * The Dashboard always renders when one of its reads fails in local-first mode, where every read is
 * answered by a handler over IndexedDB.
 *
 * The twin of dashboardWidgetFailures.cloud.test.tsx for the other runtime. Nothing between the
 * page and IndexedDB is mocked: the real client, apiFetch, local router and handlers over
 * fake-indexeddb, holding a few invented rows. The handler behind each read throws in turn; the
 * router answers 500 for it. The redesigned Dashboard (features/dashboardRedesign) must render,
 * the card built from that read must say it could not load, with Try again, and every other card
 * on the preset must show its data.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { holdingForm } from '../../../../shared/contract/scenarios/portfolio'
import { ruleForm } from '../../../../shared/contract/scenarios/recurring'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { defaultPeriod, localToday } from '../../utils/period'
import { RAW_TEXTS } from './dashboardFixtures'
import type * as ApiModule from '../../core/api'

/** The handlers that throw, and which of their calls. */
const throwing = vi.hoisted(() => ({ handlers: [] as string[] }))

vi.mock('../../core/storage/localHandlers', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const wrapped: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(real)) {
    if (typeof value !== 'function') {
      wrapped[name] = value
      continue
    }
    wrapped[name] = (...args: unknown[]) => {
      if (throwing.handlers.includes(name)) {
        throw new Error('Sample handler failure: cannot read the store')
      }
      return (value as (...a: unknown[]) => unknown)(...args)
    }
  }
  return wrapped
})

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

type Focus = 'overview' | 'spending' | 'subscriptions' | 'wealth'

/** What a card shows once its data is in: text, or an element only data draws. */
type Probe = { text: string } | { selector: string }

/**
 * Every card checked on each preset, by its `data-test-id` or, for a card without one, its
 * heading, and what it shows of the rows seeded below.
 */
const PROBES: Record<Focus, Record<string, Probe>> = {
  overview: {
    'dashboard-metrics': { text: '4,321.50' },
    'Where it went': { text: 'Sample Groceries' },
    Upcoming: { text: 'Sample Water Bill' },
    'dashboard-transactions': { text: 'Corner Shop Sample' },
    'dashboard-charts': { selector: '[data-test-id="overview-hero-bars"]' },
    'dashboard-year-grid': { selector: '[data-test-id="dashboard-year-heatgrid"]' },
  },
  spending: {
    'spending-budget-orbit': { text: 'left in your' },
    'spending-by-category': { text: 'Sample Groceries' },
    'spending-pace': { selector: '[data-test-id="spending-pace-chart"]' },
    'spending-month-calendar': { selector: '[data-test-id="spending-month-heatgrid"]' },
    'spending-entries': { text: 'Corner Shop Sample' },
  },
  subscriptions: {
    'subs-next-30-days': { text: 'Sample Gym Pass' },
    'subs-list': { text: 'Sample Water Bill' },
  },
  wealth: {
    'wealth-networth-card': { selector: '[data-test-id="wealth-networth-line"]' },
    'wealth-accounts-card': { text: 'Sample Current' },
    'wealth-holdings-card': { text: 'ZZQX' },
  },
}

interface Scenario {
  name: string
  focus: Focus
  /** The local handlers that throw together. */
  handlers: string[]
  /** The cards built from them, each of which must say it could not load. */
  failed: string[]
}

const SCENARIOS: Scenario[] = [
  {
    name: '/api/dashboard',
    focus: 'overview',
    handlers: ['dashboardMain'],
    failed: ['dashboard-metrics', 'Where it went', 'Upcoming', 'dashboard-transactions'],
  },
  {
    name: '/api/dashboard/charts and /api/dashboard/net-worth (Overview)',
    focus: 'overview',
    handlers: ['dashboardCharts', 'dashboardNetWorth'],
    failed: ['dashboard-charts'],
  },
  {
    name: '/api/dashboard/charts and /api/dashboard/net-worth (Wealth)',
    focus: 'wealth',
    handlers: ['dashboardCharts', 'dashboardNetWorth'],
    failed: ['wealth-networth-card'],
  },
  {
    name: '/api/analytics/daily-heatmap',
    focus: 'overview',
    handlers: ['analyticsDailyHeatmap'],
    failed: ['dashboard-year-grid'],
  },
  // Spending draws By category and Expense entries from /api/dashboard, and the pace chart and
  // month calendar from the daily heatmap: each pair says so when its own read failed.
  {
    name: '/api/dashboard on Spending',
    focus: 'spending',
    handlers: ['dashboardMain'],
    failed: ['spending-by-category', 'spending-entries'],
  },
  {
    name: '/api/analytics/daily-heatmap on Spending',
    focus: 'spending',
    handlers: ['analyticsDailyHeatmap'],
    failed: ['spending-pace', 'spending-month-calendar'],
  },
  {
    name: '/api/budgets/summary',
    focus: 'spending',
    handlers: ['budgetsSummary'],
    failed: ['spending-budget-orbit'],
  },
  {
    name: '/api/bills and /api/recurring',
    focus: 'subscriptions',
    handlers: ['billsList', 'recurringList'],
    failed: ['subs-next-30-days', 'subs-every-month', 'subs-list'],
  },
  {
    name: '/api/accounts',
    focus: 'wealth',
    handlers: ['accountsList'],
    failed: ['wealth-accounts-card'],
  },
  {
    name: '/api/portfolio/holdings',
    focus: 'wealth',
    handlers: ['portfolioHoldingsList'],
    failed: ['wealth-holdings-card'],
  },
  // The tag filter in the Views panel: a failed read leaves the filter empty and fails no card.
  { name: '/api/tags', focus: 'overview', handlers: ['tagsList'], failed: [] },
]

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

async function settle() {
  for (let i = 0; i < 12; i++) await flush()
  await new Promise((r) => setTimeout(r, 30))
  for (let i = 0; i < 12; i++) await flush()
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../dashboardRedesign/DashboardRedesign')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  throwing.handlers = []
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  history.replaceState(null, '', '#dashboard')
  const db = await getDB()
  for (const store of [
    'profiles',
    'accounts',
    'categories',
    'transactions',
    'tags',
    'recurring',
    'bills',
    'budgets',
    'portfolio_holdings',
  ]) {
    if (db.objectStoreNames.contains(store)) await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Sample', created_at: '2026-01-01T00:00:00.000Z' })
  const today = localToday()
  const thisMonth = `${today.slice(0, 7)}-01`
  const account = await client.apiPost<{ id: number }>('/api/accounts', {
    name: 'Sample Current',
    type: 'checking',
    balance: 0,
    currency: 'EUR',
  })
  const groceries = await client.apiPost<{ id: number }>('/api/categories', {
    name: 'Sample Groceries',
    type: 'expense',
    color: '#ef4444',
    icon: 'tag',
  })
  const wages = await client.apiPost<{ id: number }>('/api/categories', {
    name: 'Sample Wages',
    type: 'income',
    color: '#3b82f6',
    icon: 'tag',
  })
  await client.apiPost('/api/transactions', {
    type: 'income',
    amount: 4321.5,
    description: 'Sample Payroll',
    date: thisMonth,
    category_id: wages.id,
    account_id: account.id,
  })
  await client.apiPost('/api/transactions', {
    type: 'expense',
    amount: 1234.25,
    description: 'Corner Shop Sample',
    date: today,
    category_id: groceries.id,
    account_id: account.id,
  })
  await client.apiPost('/api/budgets', {
    category_id: groceries.id,
    amount: 2000,
    period: 'monthly',
    start_date: thisMonth,
  })
  await client.apiPost('/api/portfolio/holdings', holdingForm({ ticker: 'ZZQX', shares: 4 }))
  await client.apiPost(
    '/api/recurring',
    ruleForm({ description: 'Sample Gym Pass', amount: 25, next_date: today })
  )
  await client.apiPost('/api/bills', billForm({ name: 'Sample Water Bill', dueDate: today }))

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
  setPeriod(defaultPeriod())
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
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

/** A card, by its `data-test-id` or, for one without, by its heading. */
const card = (id: string) =>
  host.querySelector<HTMLElement>(`[data-test-id="${id}"]`) ??
  [...host.querySelectorAll<HTMLElement>('section')].find(
    (s) => s.querySelector('h2')?.textContent?.trim() === id
  ) ??
  null
const failureIn = (id: string) => card(id)?.querySelector<HTMLElement>('[role="alert"]') ?? null

function expectShowsData(id: string, probe: Probe) {
  const box = card(id)
  expect(box, id).not.toBeNull()
  expect(failureIn(id), `${id} keeps its data`).toBeNull()
  if ('text' in probe) expect(box!.textContent, id).toContain(probe.text)
  else expect(box!.querySelector(probe.selector), id).not.toBeNull()
}

describe('local-first: every card renders when nothing fails', () => {
  it.each(Object.keys(PROBES) as Focus[])('shows every %s card with its data', async (focus) => {
    await mountDashboard(focus)
    for (const [id, probe] of Object.entries(PROBES[focus])) expectShowsData(id, probe)
  })
})

describe.each(SCENARIOS)('local-first: when the handler for $name throws', (scenario) => {
  it('the page renders and only its card says so', async () => {
    throwing.handlers = scenario.handlers
    await mountDashboard(scenario.focus)

    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
    for (const raw of [...RAW_TEXTS, 'Sample handler failure']) {
      expect(host.textContent).not.toContain(raw)
    }

    for (const id of scenario.failed) {
      const failure = failureIn(id)
      expect(failure, `${id} says it could not load`).not.toBeNull()
      expect(failure!.textContent, id).toContain('Could not load this.')
      const retry = [...failure!.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Try again'
      )
      expect(retry, `${id} offers Try again`).toBeTruthy()
    }
    for (const [id, probe] of Object.entries(PROBES[scenario.focus])) {
      if (scenario.failed.includes(id)) continue
      expectShowsData(id, probe)
    }
  })
})
