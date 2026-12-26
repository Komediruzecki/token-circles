/**
 * A profile nobody chose a currency for is shown in the one this tab shows, and the first account saved in it
 * gives it that one on the Worker (worker/src/base-currency.ts). The tab has to hear of it: it went on
 * showing Partner's dollars in francs once Cabin had been open, and what was saved there next was refused.
 *
 * The real App runs in cloud mode against a stand-in Worker that keeps each profile's currency. Every name
 * is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { apiPut, getLocalCurrency } from '../core/api'
import { setCurrentProfile, setPage, setProfiles, useAppState } from '../core/appStore'
import { requestProfileSwitch } from '../core/profileAccess'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p>Dashboard</p>, accounts: () => <p>Accounts</p> },
}))

const HOME = 1
const CABIN = 2
const PARTNER = 3
/** What the Worker has stored for each profile, null where nobody chose. */
let currencies: Record<number, string | null> = {}
let listReads = 0

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

async function worker(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = urlOf(input).pathname
  if (path === '/api/auth/me') return json({ id: 1, username: 'sam', role: 'user' })
  if (path === '/api/profiles') {
    listReads += 1
    return json(
      [
        [HOME, 'Home'],
        [CABIN, 'Cabin'],
        [PARTNER, 'Partner'],
      ].map(([id, name]) => ({
        id,
        name,
        created_at: '2026-01-01T00:00:00.000Z',
        is_owner: 1,
        visibility: 'private',
        currency: currencies[Number(id)],
      }))
    )
  }
  if (path === '/api/accounts/7' && init?.method === 'PUT') {
    const { currency } = JSON.parse(init.body as string) as { currency: string }
    currencies[PARTNER] ??= currency
    return json({ message: 'Account updated' })
  }
  return json([])
}

const state = useAppState()
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../App')
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  currencies = { [HOME]: 'USD', [CABIN]: 'CHF', [PARTNER]: null }
  listReads = 0
  setProfiles([])
  setCurrentProfile(null)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal('fetch', vi.fn(worker))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setPage('dashboard')
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The App, signed in as Sam, on the given profile. */
async function mountOn(profileId: number) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  localStorage.setItem('currentProfileId', String(profileId))
  localStorage.setItem('selectedProfileIds', JSON.stringify([profileId]))
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  await vi.waitFor(
    () => {
      expect(state.currentProfile?.id).toBe(profileId)
    },
    { timeout: 10_000 }
  )
  await settle()
}

const open = async (profileId: number) => {
  requestProfileSwitch(profileId)
  await vi.waitFor(() => {
    expect(state.currentProfile?.id).toBe(profileId)
  })
  await settle()
}

describe('a profile given its currency by an account saved in it', () => {
  it('is shown in that one again after another profile was open', async () => {
    await mountOn(HOME)
    await open(PARTNER)
    expect(getLocalCurrency()).toBe('USD')
    await apiPut('/api/accounts/7', { name: 'Till at the shop', currency: getLocalCurrency() })
    await settle()
    await open(CABIN)
    expect(getLocalCurrency()).toBe('CHF')
    await open(PARTNER)
    expect(getLocalCurrency()).toBe('USD')
  })

  it('reads the profiles again for it, and not once every profile has one', async () => {
    await mountOn(PARTNER)
    const atStart = listReads
    await apiPut('/api/accounts/7', { name: 'Till', currency: 'USD' })
    await settle()
    expect(listReads).toBe(atStart + 1)
    await apiPut('/api/accounts/7', { name: 'Till again', currency: 'USD' })
    await settle()
    expect(listReads).toBe(atStart + 1)
  })
})
