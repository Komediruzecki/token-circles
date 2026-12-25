/**
 * Getting started's step for entries with no category links to `#transactions?uncategorised=1`.
 * The page then lists what the step counted: the active profile's entries with no category,
 * transfers aside, from all time, whatever filters the list had before. A note above the list
 * says so, with the way back to every entry.
 *
 * Ported from the legacy features/Transactions.tsx to the shipped page
 * (features/transactionsRedesign/TransactionsRedesign.tsx): its type filters are tabs, its search
 * is "Search transactions", and reconciled entries are hidden from the filter bar's Reconciled.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setPage } from '../../core/appStore'
import { invalidateForRequest } from '../../core/dataVersions'
import { period, setPeriod } from '../../core/periodStore'
import { fromPill } from '../../utils/period'
import type { Transaction } from '../../types/models'

const thisMonth = new Date().toISOString().slice(0, 7)

const tx = (id: number, description: string, over: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    profile_id: 1,
    description,
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date: `${thisMonth}-02`,
    account_id: null,
    transfer_account_id: null,
    category_id: null,
    category_name: null,
    category_color: null,
    reconciled: false,
    tags: [],
    ...over,
  }) as unknown as Transaction

const serverTransactions: Transaction[] = [
  // Two years back: outside any month the period bar was on.
  tx(1, 'Old market', { date: '2024-03-04', reconciled: true }),
  tx(2, 'Refund', { type: 'income' }),
  tx(3, 'Groceries', {
    category_id: 7 as never,
    category_name: 'Food',
    account_id: 3 as never,
    tags: [{ id: 9, name: 'Trip', color: '#336699' }] as never,
  }),
  tx(4, 'To savings', { type: 'transfer' }),
  // Another profile's, shown with both ticked: not what the step counted.
  tx(5, 'Their lunch', { profile_id: 2 as never }),
]

/** What the next category read answers, when a test says so; the profile's one category otherwise. */
const categoryRead = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  api: new Proxy(
    {
      getTransactions: vi.fn(async () => serverTransactions),
      getCategories: vi.fn(() => {
        const next = categoryRead.next
        categoryRead.next = null
        return next
          ? next()
          : Promise.resolve([{ id: 7, name: 'Food', type: 'expense', profile_id: 1 }])
      }),
      getTags: vi.fn(async () => [{ id: 9, name: 'Trip', color: '#336699', profile_id: 1 }]),
      getAccounts: vi.fn(async () => [{ id: 3, name: 'Main', profile_id: 1 }]),
    } as Record<string, unknown>,
    // Anything else the page and its children read (people, recurring rules) is an empty list.
    { get: (target, name: string) => target[name] ?? (async () => []) }
  ),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  localStorage.setItem('currentProfileId', '1')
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
  setPage('transactions')
  setPeriod(fromPill('thisMonth'))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  categoryRead.next = null
  dispose?.()
  host?.remove()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function mountTransactions() {
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await flush()
  await flush()
  return host
}

/** The description of each row on screen, without the tags shown beside it. */
const shown = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')).map(
    (row) =>
      row
        .querySelector('[data-test-id="transactions-cell-description"] button')
        ?.textContent?.trim() ?? ''
  )

const note = () => host.querySelector('[data-test-id="uncategorised-note"]')

describe('arriving from Getting started', () => {
  it('lists the entries with no category, from all time, and says so', async () => {
    history.replaceState(null, '', '#transactions?uncategorised=1')
    await mountTransactions()

    expect(shown().sort()).toEqual(['Old market', 'Refund'])
    expect(note()?.textContent).toContain('Showing the 2 entries without a category.')
    expect(period().preset).toBe('all')
    // Taken off the address, so a reload shows the list as usual.
    expect(window.location.hash).not.toContain('uncategorised')
  })

  it('shows every entry again from the note', async () => {
    history.replaceState(null, '', '#transactions?uncategorised=1')
    await mountTransactions()

    host.querySelector<HTMLButtonElement>('[data-test-id="uncategorised-show-all"]')!.click()
    await flush()

    expect(note()).toBeNull()
    expect(shown()).toEqual(expect.arrayContaining(['Old market', 'Refund', 'Groceries']))
  })

  it('follows a link that arrives once the page is open', async () => {
    await mountTransactions()
    expect(note()).toBeNull()
    expect(shown()).toContain('Groceries')

    history.replaceState(null, '', '#transactions?uncategorised=1')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await flush()

    expect(shown().sort()).toEqual(['Old market', 'Refund'])
  })

  it('clears the filters the list had, so it shows the entries the step counted', async () => {
    // Filters from an earlier visit: a category, an account and a tag from a link, a type, a
    // search, and reconciled entries hidden.
    history.replaceState(null, '', '#transactions?category=Food&account=3&tag=9')
    await mountTransactions()
    host.querySelector<HTMLButtonElement>('[role="tab"][data-test-id="tx-filter-expense"]')!.click()
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Search transactions"]')!
    search.value = 'Gro'
    search.dispatchEvent(new InputEvent('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('[data-test-id="filter-reconciled"]')!.click()
    await flush()
    expect(shown()).toEqual(['Groceries'])

    history.replaceState(null, '', '#transactions?uncategorised=1')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await flush()

    expect(shown().sort()).toEqual(['Old market', 'Refund'])
    expect(note()?.textContent).toContain('Showing the 2 entries without a category.')
    expect(search.value).toBe('')
    // The type tab picked earlier lets go; the list's tab is the uncategorized one.
    const selected = (id: string) =>
      host
        .querySelector(`[role="tab"][data-test-id="tx-filter-${id}"]`)
        ?.getAttribute('aria-selected')
    expect(selected('expense')).toBe('false')
    expect(selected('uncategorised')).toBe('true')
  })
})

describe('filing them from the note', () => {
  const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)

  it('opens Auto-categorize, and hands its focus on when the last one is filed', async () => {
    history.replaceState(null, '', '#transactions?uncategorised=1')
    await mountTransactions()
    const modal = host.querySelector('[data-test-id="auto-cat-modal"]')!
    expect(modal.getAttribute('aria-modal')).toBeNull()
    button('uncategorised-auto-categorize')!.click()
    expect(modal.getAttribute('aria-modal')).toBe('true')
    await flush()
    expect(modal.querySelectorAll('[data-test-id="auto-cat-row"]')).toHaveLength(2)
    modal.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click()

    // Both are filed, and the page reads again while the button has the focus.
    button('uncategorised-auto-categorize')!.focus()
    const before = serverTransactions.splice(0)
    serverTransactions.push(
      ...before.map((row) => ({ ...row, category_id: 7, category_name: 'Food' }) as Transaction)
    )
    try {
      invalidateForRequest('/api/transactions/1', 'PUT', true)
      await vi.waitFor(() => {
        expect(note()?.textContent).toContain('Every entry has a category.')
      })
      expect(button('uncategorised-auto-categorize')).toBeNull()
      expect(document.activeElement).toBe(button('uncategorised-show-all'))
    } finally {
      serverTransactions.splice(0, serverTransactions.length, ...before)
    }
  })
})

describe('an entry under a category the profile no longer has', () => {
  // Before #384 (July 2026), deleting a category left its entries pointing at it. The row shows
  // no category, and Getting started counts it as without one; the list it links to shows it.
  const gone = tx(6, 'Old pharmacy', { date: '2025-02-03', category_id: 42 as never })

  it('is listed with the entries without a category, so it can be sorted', async () => {
    serverTransactions.push(gone)
    try {
      history.replaceState(null, '', '#transactions?uncategorised=1')
      await mountTransactions()
      expect(shown().sort()).toEqual(['Old market', 'Old pharmacy', 'Refund'])
      expect(note()?.textContent).toContain('Showing the 3 entries without a category.')
    } finally {
      serverTransactions.pop()
    }
  })

  it("is listed when filed under another profile's category, as circle 1 counts it", async () => {
    categoryRead.next = async () => [
      { id: 7, name: 'Food', type: 'expense', profile_id: 1 },
      { id: 8, name: 'Their food', type: 'expense', profile_id: 2 },
    ]
    serverTransactions.push(tx(6, 'Crossed lunch', { category_id: 8 as never }))
    try {
      history.replaceState(null, '', '#transactions?uncategorised=1')
      await mountTransactions()
      expect(shown().sort()).toEqual(['Crossed lunch', 'Old market', 'Refund'])
    } finally {
      serverTransactions.pop()
    }
  })

  it('is not taken for every filed entry while the categories load', async () => {
    categoryRead.next = () => new Promise(() => {})
    history.replaceState(null, '', '#transactions?uncategorised=1')
    await mountTransactions()
    // Groceries is filed under Food, which has not arrived yet.
    expect(shown().sort()).toEqual(['Old market', 'Refund'])
  })
})

describe('a profile switch', () => {
  // categoriesLoaded stayed true across a switch, so until the new profile's categories came in,
  // its filed entries were checked against the old profile's and counted as uncategorised.
  it("takes no filed entry for uncategorised while the new profile's categories load", async () => {
    serverTransactions.push(
      tx(7, 'Their market', { profile_id: 2 as never, category_id: 8 as never })
    )
    try {
      history.replaceState(null, '', '#transactions?uncategorised=1')
      await mountTransactions()
      expect(shown().sort()).toEqual(['Old market', 'Refund'])

      categoryRead.next = () => new Promise(() => {})
      localStorage.setItem('currentProfileId', '2')
      bumpProfileVersion()
      await flush()
      await flush()

      // Their market is filed under profile 2's category 8, whose list has not arrived yet.
      expect(shown()).not.toContain('Their market')
      expect(shown()).toContain('Their lunch')
    } finally {
      serverTransactions.pop()
    }
  })
})
