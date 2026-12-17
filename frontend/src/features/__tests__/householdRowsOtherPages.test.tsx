/**
 * With two profiles selected, the pages #843 and its follow-up did not change already keep a
 * change from going to the wrong profile, and this file holds them to it:
 *
 * - Loans lists every selected profile's loans, and another profile's loan opens read-only, saying
 *   whose it is: no Edit or Delete that would go to the active profile.
 * - Accounts and People read the active profile only, so every row they offer to change is the
 *   active profile's own.
 *
 * (Transactions keep another profile's rows read-only too: transactionsListProfileGating.test.tsx.)
 *
 * Run against the real local-first router on fake-indexeddb. Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import type * as ApiModule from '../../core/api'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const ROBIN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const SAM = { id: 2, name: 'Sam Sample', created_at: '2026-01-01T00:00:00.000Z' }

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined
/** Each profile's loan id, as the API gave it. */
const loans: Record<number, number> = {}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../Loans')
  await import('../accountsRedesign/AccountsRedesign')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1,2]')
  localStorage.setItem('localCurrency', 'EUR')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ROBIN)
  await db.add('profiles', SAM)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  // Each profile's own rows of one name, added while that profile is the active one, as the app
  // adds them.
  for (const profile of [ROBIN.id, SAM.id]) {
    localStorage.setItem('currentProfileId', String(profile))
    const as = { profileId: profile }
    await client.apiPost(
      '/api/accounts',
      { name: 'Sample Current', type: 'checking', balance: 1000, currency: 'EUR' },
      as
    )
    await client.apiPost('/api/people', { name: 'Sample Neighbour' }, as)
    const loan = await client.apiPost<{ id: number }>(
      '/api/loans',
      {
        name: 'Sample Car Loan',
        principal: 12000,
        interest_rate: 4,
        term_months: 48,
        start_date: '2026-01-01',
      },
      as
    )
    loans[profile] = loan.id
  }
  localStorage.setItem('currentProfileId', '1')
  setProfiles([ROBIN, SAM] as unknown as Profile[])
  setCurrentProfile(ROBIN as unknown as Profile)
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

const el = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

async function mountLoan(profile: number): Promise<void> {
  history.replaceState(null, '', `#loans/${loans[profile]}/overview`)
  setPage('loans')
  const { default: Loans } = await import('../Loans')
  dispose = render(() => <Loans />, host)
}

describe('two profiles selected: Loans', () => {
  it("opens Sam's loan read-only, saying whose it is, with no Edit or Delete", async () => {
    await mountLoan(SAM.id)
    await vi.waitFor(
      () => {
        expect(el('loans-detail-owner')?.textContent).toContain('Sam Sample')
      },
      { timeout: 10_000 }
    )
    expect(el('loans-detail-edit')).toBeNull()
    expect(el('loans-detail-delete')).toBeNull()
  })

  it("keeps Edit and Delete on Robin's own loan of the same name", async () => {
    await mountLoan(ROBIN.id)
    await vi.waitFor(
      () => {
        expect(el('loans-detail-edit')).not.toBeNull()
      },
      { timeout: 10_000 }
    )
    expect(el('loans-detail-delete')).not.toBeNull()
    expect(el('loans-detail-owner')).toBeNull()
  })
})

describe('two profiles selected: Accounts and People read the active profile only', () => {
  it("lists Robin's account and not Sam's of the same name", async () => {
    setPage('accounts')
    history.replaceState(null, '', '#accounts')
    const { default: Accounts } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <Accounts />, host)
    await vi.waitFor(
      () => {
        expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBeGreaterThan(0)
      },
      { timeout: 10_000 }
    )
    await settle()
    expect(host.querySelectorAll('[data-test-id="account-card"]')).toHaveLength(1)
    const stored = await (await getDB()).getAll('accounts')
    expect(stored.map((a) => a.profile_id).sort()).toEqual([ROBIN.id, SAM.id])
  })

  it("answers the People page with Robin's person and not Sam's of the same name", async () => {
    const summary = await client.api.getPeople()
    const people = (summary as unknown as { people: Array<{ name: string }> }).people
    expect(people.map((p) => p.name)).toEqual(['Sample Neighbour'])
    const stored = await (await getDB()).getAll('people')
    expect(stored.map((p) => p.profile_id).sort()).toEqual([ROBIN.id, SAM.id])
  })
})
