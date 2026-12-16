/**
 * The Dashboard's and Analytics' address says what the page shows: the period and the tag filter.
 *
 * Both pages put the tag filter in the address (`#analytics?tag=3`) by writing the whole query
 * afresh, on mount and on every change of tag. That dropped the period the period store keeps there
 * (`#analytics?period=2026-07`), with no hashchange to put it back: a reload kept the month or year
 * once and lost it on the next, and a copied link never carried it. The Dashboard was fixed first
 * (tests/dashboard-first-month.spec.ts saw it in a real browser); Analytics did the same.
 *
 * A trip away and back by the address (a link to `#dashboard`) left the filter on while the address
 * lost `tag=`, so a reload dropped the filter. Now the page puts the filter back on the address, as
 * the period store does for the period.
 *
 * The pages here are the redesigned ones that ship (features/dashboardRedesign, where the tag
 * filter sits in the Views panel, and features/analyticsRedesign).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { initPeriodSync } from '../../core/periodStore'
import type { JSX } from 'solid-js'
import type { PageName } from '../../types/models'

/** A made-up tag, the one each page's select offers. */
const TAGS = [{ id: 3, name: 'weekend-trip', color: '#7a5cff' }]

/** What the pages' raw reads answer: empty figures in the shape each reader expects. */
function rawRead(url: string): unknown {
  switch (url.split('?')[0]) {
    case '/api/analytics/daily-heatmap':
      return { dates: {} }
    case '/api/budgets/alerts':
      return { alerts: [] }
    case '/api/analytics/category-trends':
      return { labels: [], datasets: [], numDays: 0 }
    case '/api/dashboard/summary':
      return {}
    case '/api/analytics/weeks':
      return { weeks: [] }
    case '/api/analytics/distinct-years':
      return { years: [2026], minYear: 2026, maxYear: 2026 }
    default:
      return []
  }
}

/** The typed client methods the pages call; anything else answers an empty list. */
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
  getTransactionYears: async () => ({ years: [2026] }),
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

interface PageUnderTest {
  name: PageName & ('dashboard' | 'analytics')
  load: () => Promise<{ default: () => JSX.Element }>
}

const PAGES: PageUnderTest[] = [
  { name: 'dashboard', load: () => import('../dashboardRedesign/DashboardRedesign') },
  { name: 'analytics', load: () => import('../analyticsRedesign/AnalyticsRedesign') },
]

let host: HTMLDivElement
let dispose: (() => void) | undefined
let stopPeriodSync: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 5; i++) await flush()
  await new Promise((r) => setTimeout(r, 20))
  for (let i = 0; i < 5; i++) await flush()
}

// Loading the page modules is the slow part of a mount: done once up front.
beforeAll(async () => {
  for (const page of PAGES) await page.load()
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

function unmount() {
  dispose?.()
  dispose = undefined
  stopPeriodSync?.()
  stopPeriodSync = undefined
}

afterEach(() => {
  unmount()
  host?.remove()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

/** Opens the app at `hash`, as a reload or a copied link does: App wires the period, then the page. */
async function openAt(page: PageUnderTest, hash: string) {
  history.replaceState(null, '', hash)
  stopPeriodSync = initPeriodSync()
  setPage(page.name)
  const { default: Page } = await page.load()
  dispose = render(() => <Page />, host)
  await settle()
}

/** Goes to `hash` as a link does: the address changes and a hashchange follows. */
async function follow(hash: string) {
  window.location.hash = hash
  await settle()
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

/** The page's tag select. The Dashboard keeps it in its Views panel, opened on demand. */
function tagSelect(page: PageUnderTest): HTMLSelectElement {
  const select = () =>
    host.querySelector<HTMLSelectElement>(`[data-test-id="${page.name}-tag-filter"]`)
  if (!select() && page.name === 'dashboard') byTestId('dashboard-views')!.click()
  return select()!
}

function chooseTag(page: PageUnderTest, id: string) {
  const select = tagSelect(page)
  select.value = id
  select.dispatchEvent(new Event('change'))
}

describe.each(PAGES)("$name's address", (page) => {
  const at = (query: string) => `#${page.name}${query}`

  it('keeps the period it opened on', async () => {
    await openAt(page, at('?period=2026-07'))
    expect(window.location.hash).toBe(at('?period=2026-07'))
  })

  it('keeps the period beside the tag it opened on', async () => {
    await openAt(page, at('?period=2026-07&tag=3'))
    expect(window.location.hash).toBe(at('?period=2026-07&tag=3'))
    expect(byTestId(`${page.name}-tag-banner`)).not.toBeNull()
  })

  it("applies an older link's tagId", async () => {
    await openAt(page, at('?period=2026-07&tagId=3'))
    expect(byTestId(`${page.name}-tag-banner`)).not.toBeNull()
  })

  it('takes a chosen tag beside the period, and drops only the tag when it is cleared', async () => {
    await openAt(page, at('?period=2026-07'))
    chooseTag(page, '3')
    await settle()
    expect(window.location.hash).toBe(at('?period=2026-07&tag=3'))

    byTestId(`${page.name}-tag-clear`)!.click()
    await settle()
    expect(window.location.hash).toBe(at('?period=2026-07'))
  })

  it('keeps a cleared filter off the address after a trip away and back', async () => {
    await openAt(page, at('?period=2026-07&tag=3'))
    byTestId(`${page.name}-tag-clear`)!.click()
    await settle()
    await follow('#transactions')
    await follow(at(''))
    expect(byTestId(`${page.name}-tag-banner`)).toBeNull()
    expect(window.location.hash).toBe(at('?period=2026-07'))
  })
})

// Analytics only: the Dashboard does not rewrite an older tagId link, nor put the filter back on
// the address after a trip away and back.
describe.each(PAGES.filter((page) => page.name === 'analytics'))("$name's address", (page) => {
  const at = (query: string) => `#${page.name}${query}`

  it("lets an older link's tagId give way to tag", async () => {
    await openAt(page, at('?period=2026-07&tagId=3'))
    expect(window.location.hash).toBe(at('?period=2026-07&tag=3'))
    expect(byTestId(`${page.name}-tag-banner`)).not.toBeNull()
  })

  it('says the filter it shows after a trip away and back, so a reload keeps it', async () => {
    await openAt(page, at('?period=2026-07'))
    chooseTag(page, '3')
    await settle()
    await follow('#transactions')
    expect(window.location.hash).toBe('#transactions?period=2026-07')

    // Back by a link that names the page alone, as the menu's does.
    await follow(at(''))
    expect(byTestId(`${page.name}-tag-banner`)).not.toBeNull()
    expect(window.location.hash).toBe(at('?period=2026-07&tag=3'))

    const address = window.location.hash
    unmount()
    await openAt(page, address)
    expect(byTestId(`${page.name}-tag-banner`)).not.toBeNull()
    expect(tagSelect(page).value).toBe('3')
  })
})
