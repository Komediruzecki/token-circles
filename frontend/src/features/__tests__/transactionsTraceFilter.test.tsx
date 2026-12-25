/**
 * A Trace deep link (`#transactions?from=..&to=..&type=..&categoryId=..&trace=<label>`) filters
 * the Transactions list to what the trace counted, with a banner naming it, without moving the
 * app's period; Clear on the banner drops the trace's filters.
 *
 * Ported from the legacy features/Transactions.tsx to the shipped page
 * (features/transactionsRedesign/TransactionsRedesign.tsx), run against the real local-first
 * router on fake-indexeddb.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { period as globalPeriod, setPeriod } from '../../core/periodStore'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import { monthPeriod } from '../../utils/period'
import TransactionsRedesign from '../transactionsRedesign/TransactionsRedesign'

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
  it('applies standardized trace URL filters without mutating the global period, and clears cleanly', async () => {
    // User starts with March 2026 selected globally (monthPeriod uses 0-based JS month index).
    const initial = monthPeriod(2026, 2)
    setPeriod(initial)

    window.location.hash =
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&categoryId=10&trace=Groceries'
    setPage('transactions')
    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      const banner = host.querySelector('[data-test-id="transactions-trace-banner"]')
      expect(banner?.textContent).toContain('Opened from: Groceries')
      expect(host.textContent).toContain('Grocery Basket')
      expect(host.textContent).not.toContain('March Paycheck')
      expect(host.textContent).not.toContain('April Market')
    })

    // Opening a trace for another month (April) must NOT overwrite the global periodStore.
    window.location.hash =
      '#transactions?from=2026-04-01&to=2026-04-30&type=expense&trace=April+Spend'
    window.dispatchEvent(new HashChangeEvent('hashchange'))

    await vi.waitFor(() => {
      const banner = host.querySelector('[data-test-id="transactions-trace-banner"]')
      expect(banner?.textContent).toContain('Opened from: April Spend')
      expect(host.textContent).toContain('April Market')
      expect(host.textContent).not.toContain('Grocery Basket')
    })
    expect(globalPeriod()).toEqual(initial)

    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="transactions-trace-clear"]'
    )
    expect(clearBtn).toBeTruthy()
    clearBtn!.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-trace-banner"]')).toBeNull()
      // Global March period remained untouched, and type/category filters are cleared so both March entries show.
      expect(host.textContent).toContain('Grocery Basket')
      expect(host.textContent).toContain('March Paycheck')
      expect(host.textContent).not.toContain('April Market')
    })
  })

  it("opens a category by its name in every profile shown, as a figure's drawer counts it", async () => {
    const db = await getDB()
    await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-01T00:00:00.000Z' })
    await db.add('categories', {
      id: 20,
      profile_id: 2,
      name: 'Groceries',
      type: 'expense',
      color: '#59d2a2',
      icon: 'cart',
      parent_id: null,
      tax_deductible: false,
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('transactions', {
      id: 20,
      profile_id: 2,
      account_id: null,
      category_id: 20,
      type: 'expense',
      amount: 60,
      currency: 'EUR',
      description: 'Market Hall',
      date: '2026-03-20',
      reconciled: false,
      created_at: '2026-03-20T10:00:00.000Z',
    } as never)
    localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
    window.location.hash =
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&category=Groceries&trace=Groceries'
    setPage('transactions')
    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      const listed = Array.from(host.querySelectorAll('[data-test-id="transactions-row"]'), (row) =>
        /Market Hall|Grocery Basket|March Paycheck/.exec(row.textContent)?.at(0)
      )
      expect(listed.sort()).toEqual(['Grocery Basket', 'Market Hall'])
    })

    // One chip for the name, and it takes both profiles' categories out.
    const chips = () =>
      host.querySelectorAll<HTMLElement>('[aria-label="Remove Category: Groceries"]')
    expect(chips()).toHaveLength(1)
    chips()[0]!.click()
    await vi.waitFor(() => {
      expect(chips()).toHaveLength(0)
    })
  })

  it("keeps a figure's entries without a category to its type and its days", async () => {
    const db = await getDB()
    const unfiled = (id: number, over: Record<string, unknown>) =>
      db.add('transactions', {
        id,
        profile_id: 1,
        account_id: 1,
        category_id: null,
        type: 'expense',
        amount: 12,
        currency: 'EUR',
        description: 'Market Stall',
        date: '2026-03-20',
        reconciled: false,
        created_at: '2026-03-20T10:00:00.000Z',
        ...over,
      } as never)
    await unfiled(4, {})
    await unfiled(5, { type: 'income', description: 'Cash Back' })
    await unfiled(6, { date: '2026-04-20', description: 'April Stall' })
    const initial = monthPeriod(2026, 2)
    setPeriod(initial)

    window.location.hash =
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&uncategorised=1&trace=Expenses%3A+Uncategorized'
    setPage('transactions')
    dispose = render(() => <TransactionsRedesign />, host)

    const listed = () =>
      Array.from(host.querySelectorAll('[data-test-id="transactions-row"]'), (row) =>
        /Market Stall|Cash Back|April Stall|Grocery Basket/.exec(row.textContent)?.at(0)
      )
    await vi.waitFor(() => {
      expect(listed()).toEqual(['Market Stall'])
    })
    // "All time" is for Getting started's link, which has no figure to be true to.
    expect(globalPeriod()).toEqual(initial)
  })
})
