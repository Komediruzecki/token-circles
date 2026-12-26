/**
 * The account drawer on the Accounts page, for an account that works back from its first check
 * (no starting balance, no starting date, no opening): it says how the balance before that check
 * is worked out, and Add opening balance opens the Balance check on its opening form. Through the
 * real local-first router. Invented names, dates and amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { give } from '../../components/lineForm/testing'
import { apiPost } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import AccountsRedesign from '../accountsRedesign/AccountsRedesign'

let host: HTMLElement
let dispose: (() => void) | null = null
let card = 0
let everyday = 0

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Household', is_owner: true }] as never)
  setCurrentProfile({ id: 1, name: 'Household', is_owner: true } as never)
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
  setPage('accounts')

  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  // A card with no starting balance or date, a check typed on 10 Mar, and rows from before it.
  card = (await db.add('accounts', {
    name: 'Card',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    starting_date: null,
    currency: 'EUR',
    drift_tolerance: null,
    drift_check: 1,
    profile_id: 1,
  })) as number
  // An account that starts on a known day with a known balance: nothing to work back.
  everyday = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 800,
    starting_balance: 800,
    starting_date: '2026-01-01',
    currency: 'EUR',
    drift_tolerance: null,
    drift_check: 1,
    profile_id: 1,
  })) as number
  await apiPost(`/api/accounts/${card}/anchors`, { as_of_date: '2026-03-10', balance: 1000 })
  await apiPost(`/api/accounts/${everyday}/anchors`, { as_of_date: '2026-03-10', balance: 800 })
  for (const [date, amount] of [
    ['2026-02-05', 100],
    ['2026-03-03', 200],
  ] as const) {
    await db.add('transactions', {
      profile_id: 1,
      type: 'expense',
      description: 'Market',
      amount,
      currency: 'EUR',
      date,
      account_id: card,
      created_at: `${date}T08:00:00.000Z`,
    })
  }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
  vi.unstubAllGlobals()
})

const byTestId = (testId: string) => host.querySelector(`[data-test-id="${testId}"]`)

async function openDrawer(name: string) {
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBe(2)
  })
  const button = Array.from(host.querySelectorAll('[data-test-id="account-name"]')).find(
    (el) => el.textContent?.trim() === name
  ) as HTMLButtonElement
  button.click()
  await vi.waitFor(() => {
    expect(byTestId('account-detail-drawer')).not.toBeNull()
  })
}

const fill = (testId: string, value: string) => {
  give(byTestId(testId) as HTMLElement, value)
}

describe('the account drawer for an account that works back from its first check', () => {
  it('says how the balance is worked out, and Add opening balance opens the opening form', async () => {
    dispose = render(() => <AccountsRedesign />, host)
    await openDrawer('Card')
    await vi.waitFor(() => {
      expect(byTestId('drawer-works-back')).not.toBeNull()
    })
    const line = byTestId('drawer-works-back')!.textContent ?? ''
    expect(line).toContain(
      'Until 10 Mar 2026, the app works this balance back from your first check: its balance less the rows in between.'
    )
    expect(line).not.toMatch(/—/)

    ;(byTestId('drawer-add-opening-btn') as HTMLButtonElement).click()
    // The Balance check opens on the opening form, with nothing more to press.
    await vi.waitFor(() => {
      expect(byTestId('balance-check-opening-form')).not.toBeNull()
      expect(byTestId('account-detail-drawer')).toBeNull()
    })
    fill('balance-check-opening-day', '2026-02-01')
    fill('balance-check-opening-balance', '1000')
    ;(byTestId('line-add-balance_date') as HTMLButtonElement).click()
    fill('balance-check-opening-balance-day', '2026-03-10')
    ;(byTestId('balance-check-opening-save') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(byTestId('balance-check-works-back')).toBeNull()
    })
    ;(byTestId('balance-check-close') as HTMLButtonElement).click()

    // The account adds up from 1 Feb now: the drawer has nothing to say about it, once the accounts
    // are read again.
    await openDrawer('Card')
    await vi.waitFor(() => {
      expect(byTestId('drawer-exact-balance')).not.toBeNull()
      expect(byTestId('drawer-works-back')).toBeNull()
    })
    const db = await getDB()
    expect(await db.get('accounts', card)).toMatchObject({
      starting_balance: 1300,
      starting_date: '2026-02-01',
    })
  })

  it('says nothing for an account with a starting balance and date', async () => {
    dispose = render(() => <AccountsRedesign />, host)
    await openDrawer('Everyday')
    await vi.waitFor(() => {
      expect(byTestId('drawer-exact-balance')).not.toBeNull()
    })
    expect(byTestId('drawer-works-back')).toBeNull()
  })
})
