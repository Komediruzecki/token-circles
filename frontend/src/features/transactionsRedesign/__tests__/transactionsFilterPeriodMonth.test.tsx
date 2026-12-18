/**
 * The period bar names and selects months on the person's calendar.
 *
 * A month was once built as local midnight on the 1st and printed with toISOString(), which is
 * the UTC date: east of UTC that is the last day of the month before, so picking October in Zagreb
 * asked for 30 September to 30 October. And a stored '2026-10-01' was read back with new Date(),
 * which parses it as UTC midnight: west of UTC that is the evening of 30 September, so the picker
 * showed September for an October range.
 *
 * On the shipped page the period is chosen in its period bar (step back and forward, or the
 * period picker), and the list shows the rows of that period. This file steps and reads it there.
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

const hostZone = process.env.TZ
let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined
let read: ReturnType<typeof vi.spyOn>

const row = (id: number, date: string): Transaction =>
  ({
    id,
    profile_id: 1,
    description: `Sample entry ${date}`,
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

/** Each edge of October 2026 and the day on either side of it, and of January 2027. */
const ROWS = [
  row(1, '2026-09-30'),
  row(2, '2026-10-01'),
  row(3, '2026-10-31'),
  row(4, '2026-11-01'),
  row(5, '2026-12-31'),
  row(6, '2027-01-01'),
  row(7, '2027-01-31'),
  row(8, '2027-02-01'),
]

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Sample Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample Personal', created_at: '2026-01-01' } as never)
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
  read = vi.spyOn(api, 'getTransactions').mockResolvedValue(ROWS)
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
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

async function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <TransactionsRedesign />, host)
  await vi.waitFor(() => {
    expect(read).toHaveBeenCalled()
    expect(host!.querySelector('[data-test-id="transactions-loading"]')).toBeNull()
  })
}

const byTestId = (id: string) => host!.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!
/** The dates of the rows listed, oldest first. */
const listedDates = () =>
  Array.from(host!.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]'))
    .map((r) =>
      (r.querySelector('[data-test-id="transactions-cell-description"] button')?.textContent ?? '')
        .replace('Sample entry ', '')
        .trim()
    )
    .sort()
const label = () => byTestId('period-label').textContent?.trim() ?? ''

describe('the period bar, on the calendar of the person using it', () => {
  it('east of UTC, stepping to October lists 1 to 31 October', async () => {
    process.env.TZ = 'Europe/Zagreb'
    setPeriod(monthPeriod(2026, 8))
    await mount()
    expect(listedDates()).toEqual(['2026-09-30'])

    byTestId('period-next').click()
    await vi.waitFor(() => {
      expect(listedDates()).toEqual(['2026-10-01', '2026-10-31'])
    })
    expect(label()).toMatch(/Oct/)
    expect(label()).toMatch(/2026/)
  })

  it('west of UTC, October shows October and 2026, and its rows', async () => {
    process.env.TZ = 'America/Los_Angeles'
    setPeriod(monthPeriod(2026, 9))
    await mount()

    expect(label()).toMatch(/Oct/)
    expect(label()).not.toMatch(/Sep/)
    expect(label()).toMatch(/2026/)
    expect(listedDates()).toEqual(['2026-10-01', '2026-10-31'])
  })

  it('west of UTC, a range from 1 January is in the new year', async () => {
    process.env.TZ = 'America/Los_Angeles'
    setPeriod({ mode: 'range', year: 2027, from: '2027-01-01', to: '2027-01-31', preset: 'custom' })
    await mount()

    expect(label()).toMatch(/Jan/)
    expect(label()).not.toMatch(/Dec/)
    expect(label()).toMatch(/2027/)
    expect(listedDates()).toEqual(['2027-01-01', '2027-01-31'])
  })

  it('west of UTC, stepping back from January lands on December of the year before', async () => {
    process.env.TZ = 'America/Los_Angeles'
    setPeriod(monthPeriod(2027, 0))
    await mount()
    expect(listedDates()).toEqual(['2027-01-01', '2027-01-31'])

    byTestId('period-prev').click()
    await vi.waitFor(() => {
      expect(listedDates()).toEqual(['2026-12-31'])
    })
    expect(label()).toMatch(/Dec/)
    expect(label()).toMatch(/2026/)
  })
})
