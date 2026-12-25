/**
 * The list aggregates across the household's profiles, but writes are scoped to the active
 * profile. A row owned by another profile is gated on the shipped page: its selection checkbox is
 * disabled and says why, select-all skips it, and opening it shows its details read-only, with no
 * Duplicate, Delete or Save. So an edit, delete or bulk action cannot fail with "Transaction not
 * found." On a View only profile every row is gated the same way, with the profile's own reason.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../../core/api'
import {
  bumpProfileVersion,
  getPage,
  setCurrentProfile,
  setPage,
  setProfiles,
} from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateForRequest } from '../../../core/dataVersions'
import { setOrbitAddFailed } from '../../../core/orbitAdd'
import { setPeriod } from '../../../core/periodStore'
import { readOnlyReason } from '../../../core/profileAccess'
import { asOldServer } from '../../__tests__/transactionPages'
import TransactionsRedesign from '../TransactionsRedesign'
import type { Transaction } from '../../../types/models'

const PERSONAL = { id: 1, name: 'Sample Personal', created_at: '2026-01-01' }
const PARTNER = { id: 2, name: 'Sample Partner', created_at: '2026-01-01' }

function tx(id: number, profileId: number): Transaction {
  return {
    id,
    profile_id: profileId,
    description: `Sample row ${id}`,
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date: `2026-01-0${id}`,
    account_id: null,
    transfer_account_id: null,
    category_id: null,
    category_name: null,
    category_color: null,
    reconciled: false,
    tags: [],
  } as unknown as Transaction
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([PERSONAL, PARTNER] as never)
  setCurrentProfile(PERSONAL as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  setPage('transactions')
  // The page's own Add button shows when the floating add button is not there to do it.
  setOrbitAddFailed(true)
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(api, 'getCategories').mockResolvedValue([])
  asOldServer()
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  setProfiles([])
  setOrbitAddFailed(false)
})

async function mount(list: Transaction[]) {
  vi.spyOn(api, 'getTransactions').mockResolvedValue(list)
  dispose = render(() => <TransactionsRedesign />, host)
  await vi.waitFor(() => {
    expect(rows()).toHaveLength(list.length)
  })
}

const rows = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]'))
const rowFor = (description: string) => rows().find((r) => r.textContent?.includes(description))!
const checkbox = (row: HTMLElement) => row.querySelector<HTMLInputElement>('input[type=checkbox]')!
const selectionCount = () =>
  host
    .querySelector('[data-test-id="bulk-action-bar"]')
    ?.querySelector('span')
    ?.textContent?.trim() ?? null

describe("another profile's rows", () => {
  it('cannot be selected, and the checkbox says why', async () => {
    await mount([tx(1, 1), tx(2, 2)])

    const own = checkbox(rowFor('Sample row 1'))
    const foreign = checkbox(rowFor('Sample row 2'))
    expect(own.disabled).toBe(false)
    expect(own.title).toBe('')
    expect(foreign.disabled).toBe(true)
    expect(foreign.title).toMatch(/another profile/i)
  })

  it('select-all selects only rows owned by the active profile', async () => {
    await mount([tx(1, 1), tx(2, 2), tx(3, 1)])

    const all = host.querySelector<HTMLInputElement>(
      'thead input[type=checkbox][aria-label="Select all loaded transactions"]'
    )!
    all.checked = true
    all.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => {
      expect(selectionCount()).toBe('2 selected')
    })
    expect(checkbox(rowFor('Sample row 1')).checked).toBe(true)
    expect(checkbox(rowFor('Sample row 3')).checked).toBe(true)
    expect(checkbox(rowFor('Sample row 2')).checked).toBe(false)
  })

  it('open read-only, with no Duplicate, Delete or Save', async () => {
    await mount([tx(1, 1), tx(2, 2)])

    rowFor('Sample row 2').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-readonly-notice"]')).not.toBeNull()
    })
    // Duplicate and Delete are behind the three dots, which are not there either.
    expect(host.querySelector('[data-test-id="tx-drawer-more"]')).toBeNull()
    expect(host.querySelector('[data-test-id="tx-save-btn"]')).toBeNull()
  })

  it("gates none of the active profile's own rows", async () => {
    await mount([tx(1, 1), tx(2, 1)])

    for (const row of rows()) expect(checkbox(row).disabled).toBe(false)
    expect(host.querySelector('[data-test-id="add-transaction-btn"]')).not.toBeNull()
    rowFor('Sample row 2').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-save-btn"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="tx-readonly-notice"]')).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-test-id="tx-drawer-more"]')!.click()
    expect(host.querySelector('[data-test-id="tx-delete-btn"]')).not.toBeNull()
  })
})

describe('on a View only profile', () => {
  it("gates the active profile's own rows too, with the profile's reason", async () => {
    const viewOnly = { ...PERSONAL, visibility: 'household_view', is_owner: 0, household_id: 9 }
    setProfiles([viewOnly] as never)
    setCurrentProfile(viewOnly as never)
    const reason = readOnlyReason()
    expect(reason).toBeTruthy()
    await mount([tx(1, 1), tx(2, 1)])

    for (const row of rows()) {
      expect(checkbox(row).disabled).toBe(true)
      expect(checkbox(row).title).toBe(reason)
    }
    expect(host.querySelector('[data-test-id="add-transaction-btn"]')).toBeNull()
    rowFor('Sample row 1').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-readonly-notice"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="tx-save-btn"]')).toBeNull()
  })
})

describe('on an old server, a profile switched while the list is hidden', () => {
  it('starts the new list from a fresh read, not from the rows read for the old profile', async () => {
    await mount([tx(1, 1), tx(2, 1)])
    const partner = [tx(3, 2), tx(4, 2), tx(5, 2)]
    // A read made while the list is hidden answers at once; one made once it shows waits, so
    // what shows first is what the list was started with while hidden.
    vi.spyOn(api, 'getTransactions').mockImplementation(
      () =>
        (getPage() === 'transactions' ? new Promise(() => {}) : Promise.resolve(partner)) as never
    )
    // On another page, the person switches to the partner's profile, then comes back.
    setPage('dashboard')
    localStorage.setItem('currentProfileId', '2')
    setCurrentProfile(PARTNER as never)
    bumpProfileVersion()
    await new Promise((resolve) => setTimeout(resolve, 0))
    setPage('transactions')
    await vi.waitFor(() => {
      expect(rows().map((row) => /Sample row (\d+)/.exec(row.textContent ?? '')?.[1])).toEqual([
        '5',
        '4',
        '3',
      ])
    })
  })
})

describe('on an old server, a list started while hidden after a write', () => {
  it('reads the rows again, not the ones it read before the write', async () => {
    await mount([tx(1, 1), tx(2, 1)])
    const after = [tx(1, 1), tx(2, 1), tx(3, 1)]
    // A read made while the list is hidden answers at once; one made once it shows waits.
    vi.spyOn(api, 'getTransactions').mockImplementation(
      () => (getPage() === 'transactions' ? new Promise(() => {}) : Promise.resolve(after)) as never
    )
    // On the Dashboard: a quick add, then a step of the period there.
    setPage('dashboard')
    invalidateForRequest('/api/transactions', 'POST', true)
    setPeriod({ mode: 'year', year: 2026 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    setPage('transactions')
    await vi.waitFor(() => {
      expect(rows()).toHaveLength(3)
    })
  })
})
