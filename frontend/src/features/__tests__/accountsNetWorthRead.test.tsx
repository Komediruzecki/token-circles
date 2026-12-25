/**
 * Accounts when /api/dashboard/net-worth?parts=1 cannot be read: never a part as €0 for something
 * that was not read. With an answer from before for the same profiles, it stays; without one, the
 * strip is the one without net worth's parts, over the money accounts alone. Invented amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { asked, choicesOf, shownOf } from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'

const accounts = [
  { id: 1, name: 'Sample Current', type: 'giro', balance: 2356.4, currency: 'EUR', profile_id: 1 },
  { id: 2, name: 'Sample Flat', type: 'property', balance: 230000, currency: 'EUR', profile_id: 1 },
]
const worthRead = vi.hoisted(() => ({ fail: true, loanLines: [] as unknown[] }))

vi.mock('../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
  freshProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
}))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(async (path: string) => {
    if (path === '/api/accounts') return accounts.map((a) => ({ ...a }))
    if (path === '/api/dashboard/net-worth?parts=1') {
      if (worthRead.fail) throw new Error('offline')
      return {
        totalNetWorth: 232356.4,
        money: 2356.4,
        property: 230000,
        loans: 0,
        leftOut: 0,
        accounts,
        propertyLines: [
          { id: 2, name: 'Sample Flat', value: 230000, counts: true, owed: 0, yours: null },
        ],
        loanLines: worthRead.loanLines,
        asksForHome: false,
        timeline: [],
      }
    }
    return []
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  worthRead.fail = true
  worthRead.loanLines = []
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

const text = (id: string) => host.querySelector(`[data-test-id="${id}"]`)?.textContent ?? null

describe('Accounts when net worth cannot be read', () => {
  it('shows the strip over the money accounts, and no part as €0', async () => {
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBe(2)
    })
    expect(host.querySelector('[data-test-id="summary-net-worth"]')).toBeNull()
    expect(host.querySelector('[data-test-id="summary-property"]')).toBeNull()
    expect(text('summary-balance-value')).toBe('€2,356')
    expect(text('summary-total-balance')).toContain('1 active account')
  })

  it('with an answer read before, shows net worth from it', async () => {
    worthRead.fail = false
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    await vi.waitFor(() => {
      expect(text('summary-net-worth')).toContain('€232,356')
    })
    expect(text('summary-property')).toContain('€230,000')
  })
})

describe('a new property in a household view', () => {
  const owing = (id: number, name: string, profile_id: number, property: number | null = null) => ({
    id,
    name,
    owed: 90000,
    status: 'counted',
    property_account_id: property,
    answer: 1,
    profile_id,
  })

  it("offers the open profile's housing loans alone: another's can't be on this property", async () => {
    worthRead.fail = false
    worthRead.loanLines = [
      owing(1, 'Sample Home Loan', 1),
      owing(2, 'Robin Home Loan', 5),
      owing(3, 'Sample Car Loan', 1),
      owing(4, 'Sample Flat Loan', 1, 2),
    ]
    history.replaceState(null, '', '#accounts?add=property')
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    const loans = await vi.waitFor(() => asked(document, 'Loan on this property'))
    expect(choicesOf(loans)).toEqual([{ value: '1', label: 'Sample Home Loan, €90,000 owed' }])
    // Asked for by "Add your home's value", it is on the property until it is taken off.
    expect(shownOf(loans)).toBe('Sample Home Loan, €90,000 owed')
  })
})
