/**
 * Analytics follows every write that changes a chart on it: from any page, on resume, and on a
 * profile switch.
 *
 * The legacy page's resources tracked the profile at most, and its imperative charts loaded once
 * in onMount and then only when their own controls were touched. A transaction saved elsewhere, a
 * profile switch, or a return to the tab after an hour left every one of them as it was.
 *
 * This renders the page that ships (features/analyticsRedesign/AnalyticsRedesign.tsx). Each of its
 * reads must load once on mount, once more after a write that moves its numbers, and, while the
 * page is hidden, wait and load once on the next show.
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

let reads: string[] = []
const count = (match: (url: string) => boolean) => reads.filter(match).length
const pathOf = (url: string) => url.split('?')[0]
const PREVIOUS_MONTH = 'from=2026-09-01&to=2026-09-30'

function rawRead(url: string): unknown {
  reads.push(url)
  switch (pathOf(url)) {
    case '/api/analytics/category-trends':
      return { labels: [], datasets: [] }
    case '/api/analytics/daily-heatmap':
      return { dates: {} }
    default:
      return []
  }
}

vi.mock('../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  const typed: Record<string, () => Promise<unknown>> = {
    getTransactionYears: async () => {
      reads.push('api.getTransactionYears')
      return { years: [2026] }
    },
    getTags: async () => {
      reads.push('api.getTags')
      return []
    },
  }
  return {
    ...original,
    apiGet: vi.fn(async (url: string) => rawRead(url)),
    apiHouseholdGet: vi.fn(async (url: string) => rawRead(url)),
    showToast: vi.fn(),
    toast: vi.fn(),
    api: new Proxy(typed, { get: (target, name: string) => target[name] ?? (async () => []) }),
  }
})

/**
 * One counter per reader on the page. Spending and income by category share a path; they differ
 * in their `type`.
 */
const READERS = [
  {
    reader: 'the monthly totals',
    reads: () => count((u) => pathOf(u) === '/api/stats/monthly' && !u.includes(PREVIOUS_MONTH)),
    follows: ['analytics'],
  },
  {
    // October 2026's Kept is compared with September's: a read of its own.
    reader: "the previous month's totals",
    reads: () => count((u) => pathOf(u) === '/api/stats/monthly' && u.includes(PREVIOUS_MONTH)),
    follows: ['analytics'],
  },
  {
    reader: 'the spending by category',
    reads: () => count((u) => u.startsWith('/api/analytics/category-trends?type=expense')),
    follows: ['analytics'],
  },
  {
    reader: 'the income by category',
    reads: () => count((u) => u.startsWith('/api/analytics/category-trends?type=income')),
    follows: ['analytics'],
  },
  {
    reader: 'the spending heatmap',
    reads: () => count((u) => pathOf(u) === '/api/analytics/daily-heatmap'),
    follows: ['analytics'],
  },
  {
    reader: 'the year list',
    reads: () => count((u) => u === 'api.getTransactionYears'),
    follows: ['analytics'],
  },
]

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

// Loading the page module is the slow part of a mount. Done once up front, so a loaded machine
// cannot push the first test past its timeout: a mount that outlives its test keeps counting reads
// into the next one.
beforeAll(async () => {
  await import('../analyticsRedesign/AnalyticsRedesign')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  reads = []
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
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
})

async function mountAnalytics() {
  setPage('analytics')
  const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
  dispose = render(() => <Analytics />, host)
  await settle()
}

describe.each(READERS)('$reader', ({ reads: readsOf, follows }) => {
  it('reads once on mount', async () => {
    await mountAnalytics()
    expect(readsOf()).toBe(1)
  })

  it.each(follows)('refetches once when %s is written elsewhere', async (tag) => {
    await mountAnalytics()
    invalidateEntity(tag)
    await settle()
    expect(readsOf()).toBe(2)
  })

  it('refetches once when the app resumes', async () => {
    await mountAnalytics()
    invalidateAllEntities()
    await settle()
    expect(readsOf()).toBe(2)
  })

  it('refetches once on a profile switch', async () => {
    await mountAnalytics()
    bumpProfileVersion()
    await settle()
    expect(readsOf()).toBe(2)
  })

  it('defers while Analytics is hidden and refetches once on the next show', async () => {
    await mountAnalytics()
    setPage('dashboard')
    await flush()
    for (const tag of follows) invalidateEntity(tag)
    invalidateAllEntities()
    await settle()
    expect(readsOf()).toBe(1)

    setPage('analytics')
    await settle()
    expect(readsOf()).toBe(2)
  })

  it('refetches once for a transaction saved elsewhere', async () => {
    await mountAnalytics()
    // Bumps several counters at once (`analytics`, `budgets`, ...); each reader still loads once.
    invalidateForRequest('/api/transactions', 'POST', true)
    await settle()
    expect(readsOf()).toBe(2)
  })
})

describe('the tag filter list', () => {
  const tagReads = () => count((u) => u === 'api.getTags')

  it('reads once on mount and again when a tag is written elsewhere', async () => {
    await mountAnalytics()
    expect(tagReads()).toBe(1)
    invalidateEntity('tags')
    await settle()
    expect(tagReads()).toBe(2)
  })

  it('reads again on a profile switch', async () => {
    await mountAnalytics()
    bumpProfileVersion()
    await settle()
    expect(tagReads()).toBe(2)
  })
})
