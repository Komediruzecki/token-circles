import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import Transactions from '../Transactions'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')

  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    id: 1,
    profile_id: 1,
    name: 'Checking',
    type: 'checking',
    balance: 2000,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('categories', {
    id: 10,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'cart',
    parent_id: null,
    tax_deductible: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('categories', {
    id: 11,
    profile_id: 1,
    name: 'Salary',
    type: 'income',
    color: '#6e9bff',
    icon: 'wallet',
    parent_id: null,
    tax_deductible: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('transactions', {
    id: 1,
    profile_id: 1,
    account_id: 1,
    category_id: 10,
    type: 'expense',
    amount: 95,
    currency: 'EUR',
    description: 'Grocery Basket',
    date: '2026-03-14',
    reconciled: false,
    created_at: '2026-03-14T10:00:00.000Z',
  })
  await db.add('transactions', {
    id: 2,
    profile_id: 1,
    account_id: 1,
    category_id: 11,
    type: 'income',
    amount: 3200,
    currency: 'EUR',
    description: 'March Paycheck',
    date: '2026-03-01',
    reconciled: false,
    created_at: '2026-03-01T09:00:00.000Z',
  })
  await db.add('transactions', {
    id: 3,
    profile_id: 1,
    account_id: 1,
    category_id: 10,
    type: 'expense',
    amount: 60,
    currency: 'EUR',
    description: 'April Market',
    date: '2026-04-02',
    reconciled: false,
    created_at: '2026-04-02T10:00:00.000Z',
  })

  for (const toast of toasts()) removeToast(toast.id)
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
  host.remove()
  window.location.hash = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Transactions trace deep-link banner and filter reset', () => {
  it('applies standardized trace URL filters, shows the Trace banner, and clears cleanly', async () => {
    window.location.hash =
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&categoryId=10&trace=Groceries'
    setPage('transactions')
    dispose = render(() => <Transactions />, host)

    await vi.waitFor(() => {
      const banner = host.querySelector('[data-test-id="transactions-trace-banner"]')
      expect(banner?.textContent).toContain('Filtered from Trace: Groceries')
      expect(host.textContent).toContain('Grocery Basket')
      expect(host.textContent).not.toContain('March Paycheck')
      expect(host.textContent).not.toContain('April Market')
    })

    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="transactions-trace-clear"]'
    )
    expect(clearBtn).toBeTruthy()
    clearBtn!.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-trace-banner"]')).toBeNull()
      // Same March date range stays active, but type & category filters are cleared so income shows too.
      expect(host.textContent).toContain('Grocery Basket')
      expect(host.textContent).toContain('March Paycheck')
    })

    // Navigating via hashchange while Transactions remains mounted applies the new trace filters.
    window.location.hash =
      '#transactions?from=2026-04-01&to=2026-04-30&type=expense&trace=April+Spend'
    window.dispatchEvent(new HashChangeEvent('hashchange'))

    await vi.waitFor(() => {
      const banner = host.querySelector('[data-test-id="transactions-trace-banner"]')
      expect(banner?.textContent).toContain('Filtered from Trace: April Spend')
      expect(host.textContent).toContain('April Market')
      expect(host.textContent).not.toContain('Grocery Basket')
    })
  })
})
