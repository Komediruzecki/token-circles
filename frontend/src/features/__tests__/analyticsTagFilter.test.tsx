/**
 * UI test for Plan E: selecting a tag in Analytics narrows totals and charts to that tag
 * (one-click Company P&L view) and displays an active scope banner with a Clear control.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { getDB } from '../../core/storage/idb'
import Analytics from '../Analytics'

vi.mock('../../components/Chart', () => ({ default: () => null }))
vi.mock('../../components/SankeyChart', () => ({ default: () => null }))
vi.mock('../../components/D3HeatmapChart', () => ({ default: () => null }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  }
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  window.location.hash = '#analytics'
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  const year = new Date().getFullYear()
  await db.add('profiles', { id: 1, name: 'Personal', created_at: `${year}-01-01T00:00:00.000Z` })
  await db.add('categories', {
    id: 1,
    profile_id: 1,
    name: 'Software',
    type: 'expense',
    color: '#6366f1',
    icon: 'tag',
    parent_id: null,
    tax_deductible: false,
    created_at: `${year}-01-01T00:00:00.000Z`,
  })
  await db.add('categories', {
    id: 2,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#22c55e',
    icon: 'shopping-cart',
    parent_id: null,
    tax_deductible: false,
    created_at: `${year}-01-01T00:00:00.000Z`,
  })
  await db.add('tags', {
    id: 10,
    profile_id: 1,
    name: 'Company',
    color: '#3b82f6',
    created_at: `${year}-01-01T00:00:00.000Z`,
  })
  await db.add('transactions', {
    id: 1,
    profile_id: 1,
    description: 'Cloud bill',
    amount: 100,
    amount_local: 100,
    currency: 'EUR',
    exchange_rate: 1,
    date: `${year}-01-10`,
    type: 'expense',
    category_id: 1,
    tag_ids: [10],
    tags: [{ id: 10, name: 'Company', color: '#3b82f6' }],
    beneficiary: '',
    payor: '',
    notes: '',
    created_at: `${year}-01-10T00:00:00.000Z`,
    updated_at: `${year}-01-10T00:00:00.000Z`,
  })
  await db.add('transactions', {
    id: 2,
    profile_id: 1,
    description: 'Supermarket',
    amount: 400,
    amount_local: 400,
    currency: 'EUR',
    exchange_rate: 1,
    date: `${year}-01-12`,
    type: 'expense',
    category_id: 2,
    tag_ids: [],
    tags: [],
    beneficiary: '',
    payor: '',
    notes: '',
    created_at: `${year}-01-12T00:00:00.000Z`,
    updated_at: `${year}-01-12T00:00:00.000Z`,
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

describe('Analytics tag filter selector', () => {
  it('filters totals to the chosen tag and clears back to all transactions', async () => {
    setPage('analytics')
    dispose = render(() => <Analytics />, host)

    // Initially shows combined expenses (500.00) and offers the tag selector.
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-filter"]')).toBeTruthy()
      expect(host.textContent).toContain('500.00')
    })

    const select = host.querySelector<HTMLSelectElement>('[data-test-id="analytics-tag-filter"]')!
    select.value = '10'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-banner"]')?.textContent).toContain(
        '#Company'
      )
      expect(host.textContent).toContain('100.00')
      expect(host.textContent).not.toContain('500.00')
    })

    host.querySelector<HTMLButtonElement>('[data-test-id="analytics-tag-clear"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-tag-banner"]')).toBeNull()
      expect(host.textContent).toContain('500.00')
    })
  })
})
