/**
 * The Dashboard's address carries the period and the tag together.
 *
 * The tag filter went into the address (`#dashboard?tag=3`) by writing the whole query afresh, on
 * mount and on every change of tag. That dropped the period the period store keeps there
 * (`#dashboard?period=2026-07`), with no hashchange to put it back: a reload kept the month once and
 * lost it on the next, and a copied link never carried it. The tag now joins whatever else the
 * address holds. tests/dashboard-first-month.spec.ts saw it in a real browser: after a reload the
 * address read `#dashboard`.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { initPeriodSync } from '../../core/periodStore'

/** A made-up tag, the one the select offers. */
const TAGS = [{ id: 3, name: 'weekend-trip', color: '#7a5cff' }]

function rawRead(url: string): unknown {
  const path = url.split('?')[0]
  if (path === '/api/analytics/sankey') return { nodes: [], links: [] }
  if (path === '/api/analytics/daily-heatmap') return { dates: {} }
  if (path === '/api/budgets/alerts') return { alerts: [] }
  return []
}

/** The typed client methods the Dashboard calls; anything else answers an empty list. */
const typed: Record<string, (...args: unknown[]) => Promise<unknown>> = {
  getDashboard: async () => ({
    totalIncome: 0,
    totalExpenses: 0,
    balance: 0,
    incomeByCategory: [],
    expenseByCategory: [],
    recentTransactions: [],
    upcomingBills: [],
  }),
  getDashboardCharts: async () => ({ byCategory: [], monthly: [], cashFlow: [], currency: 'EUR' }),
  getNetWorth: async () => ({ totalNetWorth: 0, timeline: [] }),
  getTags: async () => TAGS,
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

// The circles' store reads settings and holdings of its own (guidanceStore.test.ts).
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined
let stopPeriodSync: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading the page module (charts, d3) is the slow part of a mount: done once up front.
beforeAll(async () => {
  await import('../Dashboard')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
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
  stopPeriodSync?.()
  stopPeriodSync = undefined
  host?.remove()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

/** Opens the app at `hash`, as a reload or a copied link does: App wires the period, then the page. */
async function openAt(hash: string) {
  history.replaceState(null, '', hash)
  stopPeriodSync = initPeriodSync()
  setPage('dashboard')
  const { default: Dashboard } = await import('../Dashboard')
  dispose = render(() => <Dashboard />, host)
  await settle()
}

describe("the Dashboard's address", () => {
  it('keeps the period it opened on', async () => {
    await openAt('#dashboard?period=2026-07')
    expect(window.location.hash).toBe('#dashboard?period=2026-07')
  })

  it('keeps the period beside the tag it opened on', async () => {
    await openAt('#dashboard?period=2026-07&tag=3')
    expect(window.location.hash).toBe('#dashboard?period=2026-07&tag=3')
  })

  it('takes a chosen tag beside the period, and drops only the tag when it is cleared', async () => {
    await openAt('#dashboard?period=2026-07')
    const select = host.querySelector<HTMLSelectElement>('[data-test-id="dashboard-tag-filter"]')!
    select.value = '3'
    select.dispatchEvent(new Event('change'))
    await settle()
    expect(window.location.hash).toBe('#dashboard?period=2026-07&tag=3')

    host.querySelector<HTMLButtonElement>('[data-test-id="dashboard-tag-clear"]')!.click()
    await settle()
    expect(window.location.hash).toBe('#dashboard?period=2026-07')
  })
})
