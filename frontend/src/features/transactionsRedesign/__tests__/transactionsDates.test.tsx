/**
 * The Transactions list writes each date day first with the month's name, as setup's import
 * summary does (first-week test run, B6). It once wrote `toLocaleDateString()` with the browser's
 * own locale, so an English (US) browser showed "11/4/2026" for 4 November. Every page now writes
 * its dates the same way (shared/dateFormat.ts; core/__tests__/dateFormat.test.ts holds the styles
 * and the zones).
 *
 * On the shipped page a row's own cell names the day and month ("4 Nov"); the day it is grouped
 * under names the year too when it is not this year's ("4 Nov 2025").
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, formatDate } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { asOldServer } from '../../__tests__/transactionPages'
import TransactionsRedesign from '../TransactionsRedesign'
import type { Transaction } from '../../../types/models'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

const row = (id: number, date: string): Transaction =>
  ({
    id,
    profile_id: 1,
    description: `Sample Grocer ${id}`,
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date,
    account_id: null,
    transfer_account_id: null,
    category_id: null,
    category_name: null,
    category_color: null,
    reconciled: false,
    tags: [],
  }) as unknown as Transaction

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Sample Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample Personal', created_at: '2026-01-01' } as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  setPage('transactions')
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
  vi.spyOn(api, 'getCategories').mockResolvedValue([])
  asOldServer()
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  setProfiles([])
})

async function mount(list: Transaction[]) {
  vi.spyOn(api, 'getTransactions').mockResolvedValue(list)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <TransactionsRedesign />, host)
  await vi.waitFor(() => {
    expect(host!.querySelectorAll('[data-test-id="transactions-row"]')).toHaveLength(list.length)
  })
}

const dateCell = (description: string) =>
  Array.from(host!.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]'))
    .find((r) => r.textContent?.includes(description))
    ?.querySelector('[data-test-id="transactions-cell-date"]')
    ?.textContent?.trim()

const dayGroups = () =>
  Array.from(host!.querySelectorAll<HTMLElement>('[data-test-id="transactions-day-group"]')).map(
    (g) => g.textContent ?? ''
  )

describe('dates on the Transactions list', () => {
  it("reads day, then the month's name, as setup writes a date", async () => {
    await mount([row(1, '2025-11-04'), row(2, '2025-01-31')])

    expect(dateCell('Sample Grocer 1')).toBe('4 Nov')
    expect(dateCell('Sample Grocer 2')).toBe('31 Jan')
    expect(host!.textContent).not.toContain('11/4/2025')
  })

  it("names the year of a day that is not this year's", async () => {
    await mount([row(1, '2025-11-04')])

    expect(dayGroups().some((label) => label.includes('4 Nov 2025'))).toBe(true)
  })
})

describe('formatDate, shared by the list and the transaction lines on the Dashboard', () => {
  it.each([
    ['2026-11-04', '4 Nov 2026'],
    ['2026-01-31', '31 Jan 2026'],
  ])('%s reads %s', (stored, shown) => {
    expect(formatDate(stored)).toBe(shown)
  })

  it('leaves what it cannot read as it is', () => {
    expect(formatDate('someday')).toBe('someday')
  })
})
