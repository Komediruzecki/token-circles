/**
 * The Dashboard always renders when one of its reads fails in local-first mode, where every read is
 * answered by a handler over IndexedDB.
 *
 * The twin of dashboardWidgetFailures.cloud.test.tsx for the other runtime. Nothing between the
 * page and IndexedDB is mocked: the real client, apiFetch, local router and handlers over
 * fake-indexeddb, holding a few invented rows. The handler behind each read throws in turn; the
 * router answers 500 for it. The page must render, the widgets built from that read must show
 * their own failure with Try again, and every other widget must show its data.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { ALL_WIDGET_IDS, WIDGET_STORAGE_KEY } from '../../core/dashboardWidgets'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { DASHBOARD_READS, RAW_TEXTS } from './dashboardFixtures'
import type * as ApiModule from '../../core/api'

/** The handler behind each read, and which of its calls throws. */
const throwing = vi.hoisted(() => ({
  handler: null as string | null,
  when: null as ((query: URLSearchParams) => boolean) | null,
}))

vi.mock('../../core/storage/localHandlers', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  const wrapped: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(real)) {
    if (typeof value !== 'function') {
      wrapped[name] = value
      continue
    }
    wrapped[name] = (...args: unknown[]) => {
      // A read's handler gets the request's query (URLSearchParams) first, when it takes one.
      const query = args[0] instanceof URLSearchParams ? args[0] : new URLSearchParams()
      if (throwing.handler === name && (!throwing.when || throwing.when(query))) {
        throw new Error('Sample handler failure: cannot read the store')
      }
      return (value as (...a: unknown[]) => unknown)(...args)
    }
  }
  return wrapped
})

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const HANDLER_FOR: Record<string, { handler: string; when?: (query: URLSearchParams) => boolean }> =
  {
    '/api/dashboard': { handler: 'dashboardMain' },
    '/api/dashboard/charts': { handler: 'dashboardCharts' },
    '/api/dashboard/net-worth': { handler: 'dashboardNetWorth' },
    '/api/analytics/sankey': { handler: 'analyticsSankey' },
    '/api/analytics/daily-heatmap': { handler: 'analyticsDailyHeatmap' },
    '/api/budgets/alerts?threshold=0': {
      handler: 'budgetsAlerts',
      when: (q) => q.get('threshold') === '0',
    },
    '/api/budgets/alerts?threshold=80': {
      handler: 'budgetsAlerts',
      when: (q) => q.get('threshold') === '80',
    },
    '/api/portfolio/holdings': { handler: 'portfolioHoldingsList' },
    '/api/recurring': { handler: 'recurringList' },
    '/api/tags': { handler: 'tagsList' },
  }

/** What each widget shows once its data is in, from the rows seeded below. */
const LOCAL_PROBES: Record<string, string> = {
  metrics: '4,321.50',
  'savings-gauge': 'Savings rate',
  'deck-sankey': 'Cash flow',
  'deck-heatmap': 'Spending heatmap',
  'deck-radar': 'of budget spent',
  'deck-trends': 'Trends',
  'deck-portfolio': 'ZZQX',
  'deck-transactions': 'Corner Shop Sample',
  'category-chart': 'Spending by Category',
  'recent-transactions': 'Corner Shop Sample',
  'budget-alerts': 'budget',
  'recurring-insights': 'Sample Gym Pass',
  'income-vs-expenses': 'Income vs Expenses',
  'chart-net-worth': 'Net Worth Over Time',
  'chart-cash-flow': 'Cash Flow (12 Months)',
}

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
  await import('../Dashboard')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  throwing.handler = null
  throwing.when = null
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify({ visibleWidgets: ALL_WIDGET_IDS }))
  localStorage.setItem('dashboard_showMore', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'categories',
    'transactions',
    'tags',
    'recurring',
    'portfolio_holdings',
  ]) {
    if (db.objectStoreNames.contains(store)) await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Sample', created_at: '2026-01-01T00:00:00.000Z' })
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
    date: '2026-09-01',
    category_id: wages.id,
  })
  await client.apiPost('/api/transactions', {
    type: 'expense',
    amount: 1234.25,
    description: 'Corner Shop Sample',
    date: '2026-09-03',
    category_id: groceries.id,
  })
  await client.apiPost('/api/portfolio/holdings', {
    ticker: 'ZZQX',
    shares: 4,
    purchase_price: 25,
    purchase_date: '2026-02-02',
  })
  await client.apiPost('/api/recurring', {
    description: 'Sample Gym Pass',
    amount: 25,
    type: 'expense',
    frequency: 'monthly',
    start_date: '2026-01-28',
    next_date: '2026-09-28',
    category_id: groceries.id,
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
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function mountDashboard() {
  setPage('dashboard')
  const { default: Dashboard } = await import('../Dashboard')
  dispose = render(() => <Dashboard />, host)
  await settle()
}

const boundary = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

describe('local-first: every widget renders when nothing fails', () => {
  it('shows every widget with its data and no failure', async () => {
    await mountDashboard()
    for (const [id, probe] of Object.entries(LOCAL_PROBES)) {
      const box = boundary(id)
      expect(box, id).not.toBeNull()
      expect(box!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(box!.textContent, id).toContain(probe)
    }
  })
})

describe.each(DASHBOARD_READS)('local-first: when the handler for $name throws', (read) => {
  it('the page renders and only its widgets show the failure', async () => {
    const target = HANDLER_FOR[read.name]
    throwing.handler = target.handler
    throwing.when = target.when ?? null
    await mountDashboard()

    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-overview-deck"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="page-failure"]')).toBeNull()
    for (const raw of [...RAW_TEXTS, 'Sample handler failure']) {
      expect(host.textContent).not.toContain(raw)
    }

    for (const id of read.widgets) {
      const failure = boundary(id)?.querySelector<HTMLElement>('[data-widget-failure]')
      expect(failure, `${id} shows its failure`).toBeTruthy()
      expect(failure!.dataset.widgetFailure, id).toBe('server')
      expect(failure!.querySelector(`[data-test-id="widget-retry-${id}"]`), id).not.toBeNull()
    }
    for (const [id, probe] of Object.entries(LOCAL_PROBES)) {
      if (read.widgets.includes(id)) continue
      const box = boundary(id)
      expect(box, id).not.toBeNull()
      expect(box!.querySelector('[data-widget-failure]'), `${id} keeps its data`).toBeNull()
      expect(box!.textContent, id).toContain(probe)
    }
  })
})
