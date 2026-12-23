/**
 * Transactions when its first read fails: "Transactions did not load" with Try again, and the
 * strip's figures each a dash named "Not loaded", never "+€0.00", "0 entries" or "0 active".
 * Before the first answer they are bars, the strip busy. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { monthPeriod } from '../../../utils/period'
import { asOldServer } from '../../__tests__/transactionPages'
import TransactionsRedesign from '../TransactionsRedesign'
import type { Transaction } from '../../../types/models'

const row = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 301,
  description: 'Corner Bakery',
  amount: 12.4,
  date: '2026-12-09',
  beneficiary: 'Corner Bakery',
  payor: '',
  category_id: 10,
  category_name: 'Groceries',
  category_color: '#2fb886',
  currency: 'EUR',
  amount_local: null,
  exchange_rate: 1,
  type: 'expense',
  notes: '',
  created_at: '2026-12-09T10:00:00Z',
  updated_at: '2026-12-09T10:00:00Z',
  profile_id: 1,
  account_id: 1,
  transfer_account_id: null,
  reconciled: false,
  means_of_payment: 'Main Checking',
  tags: [],
  receipt_id: null,
  ...overrides,
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
  setPeriod(monthPeriod(2026, 11))
  setPage('transactions')
  window.history.replaceState(null, '', '#transactions')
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
  asOldServer()
  vi.spyOn(api, 'getCategories').mockResolvedValue([])
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  window.history.replaceState(null, '', '#transactions')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const strip = () => host.querySelector<HTMLElement>('[data-test-id="transactions-summary"]')!
const recurringMeta = () =>
  host.querySelector<HTMLElement>('[data-test-id="recurring-strip"]') ?? host

describe('Transactions when its first read fails', () => {
  it('shows a dash for each figure it could not read, not a zero', async () => {
    vi.spyOn(api, 'getTransactions')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([row()])
    vi.spyOn(api, 'getRecurring').mockRejectedValue(new Error('offline'))

    dispose = render(() => <TransactionsRedesign />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-load-failed"]')).not.toBeNull()
    })
    const text = strip().textContent ?? ''
    expect(text).not.toMatch(/€|\b0 entr|\b0\b/)
    expect(strip().querySelectorAll('[data-figure="failed"]')).toHaveLength(4)
    expect(strip().getAttribute('aria-busy')).toBeNull()
    await vi.waitFor(() => {
      expect(host.textContent).not.toMatch(/0 active/)
      expect(recurringMeta().querySelector('[data-figure="failed"]')).not.toBeNull()
    })

    host
      .querySelector<HTMLButtonElement>('[data-test-id="transactions-load-failed"] button')!
      .click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-kpi-expenses"]')!.textContent).toMatch(
        /-€12\.40/
      )
    })
    expect(strip().querySelector('[data-figure]')).toBeNull()
  })

  it('waits as bars, busy, until the first answer', async () => {
    let answer: (rows: Transaction[]) => void = () => {}
    vi.spyOn(api, 'getTransactions').mockReturnValue(
      new Promise<Transaction[]>((resolve) => {
        answer = resolve
      }) as never
    )
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    dispose = render(() => <TransactionsRedesign />, host)
    await vi.waitFor(() => {
      expect(strip().getAttribute('aria-busy')).toBe('true')
    })
    expect(strip().querySelectorAll('[data-figure="waiting"]')).toHaveLength(4)
    expect(strip().textContent).not.toMatch(/€|\b0\b/)

    answer([row()])
    await vi.waitFor(() => {
      expect(strip().getAttribute('aria-busy')).toBeNull()
    })
    expect(host.querySelector('[data-test-id="tx-kpi-entries"]')!.textContent).toMatch(/1/)
  })
})
