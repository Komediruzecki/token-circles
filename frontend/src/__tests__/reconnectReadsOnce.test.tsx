/**
 * A reconnect with Accounts open reads each endpoint once.
 *
 * Release case s02b 2.15 found `GET /api/profiles` twice on every reconnect: App's household list
 * (it follows `households`) and Accounts' owner names (it follows `profiles`) each asked for it,
 * and the reconnect bumps both. Both now read it through one shared read (core/profileList.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles, useAppState } from '../core/appStore'
import { invalidateAllEntities } from '../core/dataVersions'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', async () => {
  const { default: AccountsRedesign } =
    await import('../features/accountsRedesign/AccountsRedesign')
  return {
    pages: {
      dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p>,
      accounts: AccountsRedesign,
    },
  }
})

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const PROFILES = [
  { id: 1, name: 'Sam Sample', created_at: CREATED_AT, is_owner: 1, visibility: 'private' },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Every GET the app sent, by path. */
const gets: string[] = []

function worker() {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = urlOf(input).pathname
    if ((init?.method ?? 'GET') === 'GET') gets.push(path)
    if (path === '/api/auth/me') return json({ id: 1, email: 'sam@example.test' })
    if (path === '/api/profiles') return json(PROFILES)
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    if (path === '/api/balance-checks') return json({ checks: [] })
    return json([])
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  gets.length = 0
  setProfiles([])
  setCurrentProfile(null)
  setPage('accounts')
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
  vi.stubGlobal('fetch', vi.fn(worker()))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  // Stop the connection checks this App started, before its modules are thrown away.
  ;(await import('../core/connectivity')).__resetConnectivityForTest()
  host.remove()
  window.location.hash = ''
  setPage('dashboard')
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

describe('a reconnect with Accounts open', () => {
  it('reads the profile list once', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('selectedProfileIds', JSON.stringify([1]))
    window.location.hash = '#accounts'
    const [{ App }, appStore] = await Promise.all([import('../App'), import('../core/appStore')])
    const state = appStore.useAppState()
    dispose = render(() => <App />, host)
    await vi.waitFor(() => {
      expect(state.currentProfile?.id).toBe(1)
    })
    await vi.waitFor(
      () => {
        expect(gets, gets.join(', ')).toContain('/api/accounts')
      },
      { timeout: 5000 }
    )
    await settle()
    expect(useAppState).toBeDefined()

    const before = gets.length
    // What the browser's online event does (core/dataRevalidation.ts).
    invalidateAllEntities()
    await settle()
    const after = gets.slice(before)

    expect(after.filter((path) => path === '/api/accounts')).toHaveLength(1)
    expect(
      after.filter((path) => path === '/api/profiles'),
      after.join(', ')
    ).toHaveLength(1)
  })
})
