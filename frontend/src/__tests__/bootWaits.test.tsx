/**
 * What the app says while it starts, once it has waited a while: the step it is at, so a wait has a
 * reason (BOOT.waiting, App.tsx). Two steps in each other's place would send a person to look at
 * their connection for what their own device holds up.
 */
import { openDB } from 'idb'
import { lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles } from '../core/appStore'
import { createV12Schema } from '../core/storage/__tests__/v12Schema'
import { urlOf } from '../features/__tests__/dashboardFixtures'
import type { IDBPDatabase } from 'idb'

const neverLoads = () => lazy(() => new Promise<never>(() => {}))
/** What never answers in this test. */
const stuck = vi.hoisted(() => ({ at: '' }))
vi.mock('../router', () => {
  const Never = neverLoads()
  return { pages: { dashboard: () => (stuck.at === 'page' ? <Never /> : <p>Dashboard</p>) } }
})
vi.mock('../components/onboarding/OnboardingWizard', () => {
  const Never = neverLoads()
  return { default: () => <Never /> }
})

const DB_NAME = 'finance-manager'
const ANSWERS: Record<string, unknown> = {
  '/api/auth/me': {
    id: 1,
    email: 'sample.person@example.invalid',
    email_verified: 1,
    auth_provider: 'password',
  },
  '/api/profiles': [{ id: 3, name: 'Sample Household', user_id: 1 }],
  '/api/settings': { currency: 'EUR', locale: 'en-US' },
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
/** An older tab that holds the database. */
let held: IDBPDatabase | null = null

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
  Element.prototype.scrollIntoView = () => {}
  for (const say of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, say).mockImplementation(() => {})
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
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const { pathname } = urlOf(input)
    if (pathname === stuck.at) return new Promise<never>(() => {})
    return Promise.resolve(
      new Response(JSON.stringify(ANSWERS[pathname] ?? []), {
        headers: { 'content-type': 'application/json' },
      })
    )
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  vi.useRealTimers()
  held?.close()
  held = null
  ;(await import('../core/connectivity')).__resetConnectivityForTest()
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

it.each([
  ['the sign-in check', '/api/auth/me', 'Still loading. Checking your sign-in with Token Circles.'],
  ['the profile list', '/api/profiles', 'Still loading. Loading your profiles from Token Circles.'],
  ['the data on this device', 'device', 'Still loading. Opening the data saved on this device.'],
  ['the setup of a new account', 'setup', 'Still loading. Loading part of Token Circles.'],
  ['a page', 'page', 'Still loading this page.'],
])('waiting for %s', async (_name, at, words) => {
  stuck.at = at
  const local = at === 'device'
  if (local) held = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
  localStorage.setItem('finance_storage_mode', local ? 'serverless' : 'self-hosted')
  localStorage.setItem('finance-screen', 'app')
  if (local) localStorage.setItem('finance_had_profiles', '1')
  for (const [key, value] of onboardingDecided([local ? 'local' : 1]))
    localStorage.setItem(key, value)
  const [{ App }, { ErrorBoundary }] = await Promise.all([
    import('../App'),
    import('../components/ErrorBoundary'),
  ])

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  dispose = render(
    () => (
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    ),
    host
  )
  const line = () =>
    host.querySelector('[data-test-id="boot-still-loading"], [data-page-loader]')?.textContent
  // Start-up goes on to the step first, and only then the wait counts.
  for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(10)
  if (at === 'setup') (await import('../core/onboardingStore')).startOnboarding()
  expect(line()).not.toBe(words)
  await vi.advanceTimersByTimeAsync(8000)
  expect(line()).toBe(words)
})
