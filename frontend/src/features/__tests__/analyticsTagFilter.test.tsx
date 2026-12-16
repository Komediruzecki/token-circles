/**
 * UI test for Plan E: selecting a tag in Analytics narrows totals and charts to that tag
 * (one-click Company P&L view) and displays an active scope banner with a Clear control.
 *
 * This runs the page that ships (features/analyticsRedesign/AnalyticsRedesign.tsx) against the
 * real local-first router on fake-indexeddb. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'

// Last year, so every day of the year has passed whenever this runs.
const YEAR = new Date().getFullYear() - 1

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../analyticsRedesign/AnalyticsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  window.location.hash = '#analytics'
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  const created = `${YEAR}-01-01T00:00:00.000Z`
  await db.add('profiles', { id: 1, name: 'Sample Personal', created_at: created })
  await db.add('categories', {
    id: 1,
    profile_id: 1,
    name: 'Sample Software',
    type: 'expense',
    color: '#6366f1',
    icon: 'tag',
    parent_id: null,
    tax_deductible: false,
    created_at: created,
  })
  await db.add('categories', {
    id: 2,
    profile_id: 1,
    name: 'Sample Groceries',
    type: 'expense',
    color: '#22c55e',
    icon: 'shopping-cart',
    parent_id: null,
    tax_deductible: false,
    created_at: created,
  })
  await db.add('tags', {
    id: 10,
    profile_id: 1,
    name: 'Sample Company',
    color: '#3b82f6',
    created_at: created,
  })
  await db.add('transactions', {
    id: 1,
    profile_id: 1,
    description: 'Sample Cloud Bill',
    amount: 100,
    amount_local: 100,
    currency: 'EUR',
    exchange_rate: 1,
    date: `${YEAR}-01-10`,
    type: 'expense',
    category_id: 1,
    tag_ids: [10],
    tags: [{ id: 10, name: 'Sample Company', color: '#3b82f6' }],
    beneficiary: '',
    payor: '',
    notes: '',
    created_at: `${YEAR}-01-10T00:00:00.000Z`,
    updated_at: `${YEAR}-01-10T00:00:00.000Z`,
  })
  await db.add('transactions', {
    id: 2,
    profile_id: 1,
    description: 'Sample Supermarket',
    amount: 400,
    amount_local: 400,
    currency: 'EUR',
    exchange_rate: 1,
    date: `${YEAR}-01-12`,
    type: 'expense',
    category_id: 2,
    tag_ids: [],
    tags: [],
    beneficiary: '',
    payor: '',
    notes: '',
    created_at: `${YEAR}-01-12T00:00:00.000Z`,
    updated_at: `${YEAR}-01-12T00:00:00.000Z`,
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
  setPeriod({ mode: 'year', year: YEAR, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  window.location.hash = ''
  vi.unstubAllGlobals()
})

const expenses = () =>
  host.querySelector('[data-test-id="analytics-monthly-expense"]')?.textContent ?? ''
const whereItWent = () =>
  host.querySelector('[data-test-id="analytics-where-it-went"]')?.textContent ?? ''

describe('Analytics tag filter selector', () => {
  it('filters totals to the chosen tag and clears back to all transactions', async () => {
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)

    // Initially shows combined expenses (500) and offers the tag.
    await vi.waitFor(() => {
      const select = host.querySelector<HTMLSelectElement>('[data-test-id="analytics-tag-filter"]')
      expect([...(select?.options ?? [])].map((o) => o.textContent)).toContain('#Sample Company')
      expect(expenses()).toContain('500')
      expect(whereItWent()).toContain('Sample Groceries')
    })
    expect(host.querySelector('[data-test-id="analytics-tag-banner"]')).toBeNull()

    const select = host.querySelector<HTMLSelectElement>('[data-test-id="analytics-tag-filter"]')!
    select.value = '10'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-banner"]')?.textContent).toContain(
        '#Sample Company'
      )
      expect(expenses()).toContain('100')
      expect(expenses()).not.toContain('500')
      // The categories narrow with the totals (their own read, which can land later).
      expect(whereItWent()).toContain('Sample Software')
      expect(whereItWent()).not.toContain('Sample Groceries')
    })
    // The tag is kept in the address, so a reload or a shared link keeps the scope.
    expect(window.location.hash).toContain('tag=10')

    host.querySelector<HTMLButtonElement>('[data-test-id="analytics-tag-clear"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-banner"]')).toBeNull()
      expect(expenses()).toContain('500')
      expect(whereItWent()).toContain('Sample Groceries')
    })
    expect(window.location.hash).not.toContain('tag=')
  })

  it('opens already narrowed when the address names the tag', async () => {
    window.location.hash = '#analytics?tag=10'
    setPage('analytics')
    const { default: Analytics } = await import('../analyticsRedesign/AnalyticsRedesign')
    dispose = render(() => <Analytics />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-banner"]')?.textContent).toContain(
        '#Sample Company'
      )
      expect(expenses()).toContain('100')
    })
    expect(expenses()).not.toContain('500')
  })
})
