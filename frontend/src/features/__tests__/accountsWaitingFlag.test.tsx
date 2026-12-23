/**
 * The account row's Balance check line on the page that ships (accountsRedesign/AccountsRedesign.tsx)
 * counts the rows waiting at that account's checks (L4a), so they can be found after a reload; an
 * account with none says nothing. Invented values only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import type { CheckedPeriodItemView, CheckedPeriodList } from '../../../../shared/checkedPeriod'

const account = (id: number, name: string) => ({
  id,
  name,
  type: 'giro',
  balance: 500,
  currency: 'EUR',
  bank_name: '',
  starting_balance: 500,
  profile_id: 1,
})

const waitingAt = (id: number, accountId: number, account: string): CheckedPeriodItemView => ({
  id,
  source_id: 100 + id,
  date: '2026-11-10',
  description: `Row ${id}`,
  amount: 2.5,
  currency: 'EUR',
  from_account_id: accountId,
  from_account: account,
  to_account_id: null,
  to_account: null,
  reason: '',
  checks: [{ account_id: accountId, account, as_of_date: '2026-11-30' }],
  created_at: '2026-12-01T08:00:00Z',
  twin: null,
  effect: -2.5,
})

const waiting: CheckedPeriodList = {
  total: 2,
  checks: [],
  items: [waitingAt(1, 3, 'Everyday'), waitingAt(2, 3, 'Everyday')],
  accounts: [],
}

// The page reads the profile list through the read it shares with App (core/profileList.ts).
vi.mock('../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
}))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(async (path: string) => {
    if (path === '/api/accounts') return [account(3, 'Everyday'), account(7, 'Jar')]
    if (path === '/api/profiles') return [{ id: 1, name: 'Me' }]
    if (path.startsWith('/api/transfer-reviews/checked-period')) return waiting
    return []
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('accounts')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

describe("an account card's Balance check line", () => {
  it('counts the rows waiting at its checks, and only its own', async () => {
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="account-card"]')).toHaveLength(2)
    })
    const flagOf = (name: string) => {
      const card = Array.from(host.querySelectorAll('[data-test-id="account-card"]')).find(
        (c) => c.querySelector('[data-test-id="account-name"]')?.textContent === name
      )!
      return card.querySelector('[data-test-id="account-balance-check-waiting"]')?.textContent
    }
    await vi.waitFor(() => {
      expect(flagOf('Everyday')).toBe('2 rows waiting at a check')
    })
    expect(flagOf('Jar')).toBeUndefined()
  })
})
