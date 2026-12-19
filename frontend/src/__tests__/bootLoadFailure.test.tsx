/**
 * Start-up that fails says why on the boot screen, and Try again carries on without a reload.
 *
 * Signed in, start-up reads the profile list before it draws the app. That read had no deadline
 * and its failure was swallowed: a request that never answered left the boot screen up for good,
 * and one that failed opened an app with no profiles and no word of why. Now the read has a
 * deadline (core/apiFetch.ts), and a failure that is not the connection going (offline keeps
 * #878's start: the app opens with its offline notice) holds the boot screen with the reason, Try
 * again and Reload. Too many requests waits as the answer asked and tries again by itself. A 401
 * goes to sign-in.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles } from '../core/appStore'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const reloadToLatest = vi.hoisted(() => vi.fn(async () => 'reloading' as const))
vi.mock('@pwa-kit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reloadToLatest,
}))

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

const ACCOUNT = {
  id: 1,
  email: 'sample.person@example.invalid',
  email_verified: 1,
  auth_provider: 'password',
}
const PROFILES = [{ id: 3, name: 'Sample Household', user_id: 1 }]

/** How the Worker answers `/api/profiles` in each case; `/api/auth/me` signs the person in. */
let profiles: () => Promise<Response>
/** How the Worker answers `/api/auth/me`: signed in, unless a case says otherwise. */
let me: () => Promise<Response>

function worker() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') return me()
    if (path === '/api/profiles') return profiles()
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    return json([])
  }
}

const neverAnswers = () => new Promise<Response>(() => {})
const answers = () => Promise.resolve(json(PROFILES))

let host: HTMLDivElement
let dispose: (() => void) | undefined
let online = true

beforeEach(() => {
  online = true
  me = () => Promise.resolve(json(ACCOUNT))
  reloadToLatest.mockClear()
  localStorage.clear()
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
  Element.prototype.scrollIntoView = () => {}
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online)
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
  ;(await import('../core/connectivity')).__resetConnectivityForTest()
  const deadlines = (await import('../core/apiFetch')) as Record<string, unknown>
  ;(deadlines.__setRequestDeadlinesForTest as ((ms: number | null) => void) | undefined)?.(null)
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

/** Start the app signed in, last on the app, with every request's deadline cut to 150 ms. */
async function start() {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('finance-screen', 'app')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  const fetchModule = (await import('../core/apiFetch')) as Record<string, unknown>
  ;(fetchModule.__setRequestDeadlinesForTest as ((ms: number | null) => void) | undefined)?.(150)
  const [{ App }, { ErrorBoundary }] = await Promise.all([
    import('../App'),
    import('../components/ErrorBoundary'),
  ])
  dispose = render(
    () => (
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    ),
    host
  )
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const failure = () => byTestId('boot-failure')

async function expectFailure(kind: string, title: string) {
  await vi.waitFor(
    () => {
      expect(failure()?.dataset.kind).toBe(kind)
    },
    { timeout: 4000 }
  )
  expect(failure()?.querySelector('h1')?.textContent).toBe(title)
  expect(byTestId('app-shell')).toBeNull()
}

async function expectApp() {
  await vi.waitFor(
    () => {
      expect(byTestId('app-shell')).not.toBeNull()
    },
    { timeout: 4000 }
  )
  expect(failure()).toBeNull()
  expect(reloadToLatest).not.toHaveBeenCalled()
}

describe('the profile list at start-up', () => {
  it('that never answers ends in the timeout notice, and Try again loads the app', async () => {
    profiles = neverAnswers
    await start()
    await expectFailure('timeout', 'Token Circles is taking too long')

    profiles = answers
    byTestId('boot-failure-retry')!.click()
    await expectApp()
  })

  it('answering 429 shows the wait and loads the app by itself once it ends', async () => {
    profiles = () =>
      Promise.resolve(json({ error: 'Too many requests' }, 429, { 'retry-after': '1' }))
    await start()
    await expectFailure('rate-limited', 'Too many requests')
    expect(failure()?.textContent).toContain('Trying again in 1 second.')

    profiles = answers
    await expectApp()
  })

  it('answering 503 says the server failed, and Try again loads the app', async () => {
    profiles = () => Promise.resolve(json({ error: 'Service unavailable' }, 503))
    await start()
    await expectFailure('server', 'Token Circles hit a problem')

    profiles = answers
    byTestId('boot-failure-retry')!.click()
    await expectApp()
  })

  it("answering with Cloudflare's 522 page says the server failed", async () => {
    profiles = () =>
      Promise.resolve(
        new Response('<!DOCTYPE html><html><body>Error code 522</body></html>', {
          status: 522,
          headers: { 'content-type': 'text/html' },
        })
      )
    await start()
    await expectFailure('server', 'Token Circles hit a problem')
    expect(host.textContent).not.toContain('522')
  })

  it('getting no answer while online says Token Circles cannot be reached', async () => {
    profiles = () => Promise.reject(new TypeError('Failed to fetch'))
    await start()
    await expectFailure('unreachable', "Can't reach Token Circles")

    profiles = answers
    byTestId('boot-failure-retry')!.click()
    await expectApp()
  })

  it('offline, opens the app with the offline notice, as start-up offline does', async () => {
    profiles = () => {
      online = false
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    await start()
    await expectApp()
  })

  it('answering 401 goes to sign-in', async () => {
    profiles = () => Promise.resolve(json({ error: 'Unauthorized' }, 401))
    await start()
    await vi.waitFor(
      () => {
        expect(byTestId('sign-in-screen')).not.toBeNull()
      },
      { timeout: 4000 }
    )
    expect(failure()).toBeNull()
  })
})

describe('the sign-in check at start-up', () => {
  it('that never answers opens the app last seen, saying Token Circles is not answering', async () => {
    me = neverAnswers
    profiles = answers
    await start()
    await expectApp()
    await vi.waitFor(
      () => {
        expect(byTestId('connection-notice')?.textContent).toBe(
          "Token Circles isn't answering right now. Your account loads once it does."
        )
      },
      { timeout: 4000 }
    )
  })
})

describe('a profile read that keeps failing', () => {
  it('is never a dead end: Sign out goes to sign-in at once', async () => {
    profiles = () => Promise.resolve(json({ error: 'Service unavailable' }, 503))
    await start()
    await expectFailure('server', 'Token Circles hit a problem')
    expect(byTestId('boot-failure-open-anyway')).toBeNull()

    byTestId('boot-failure-sign-out')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('sign-in-screen')).not.toBeNull()
      },
      { timeout: 4000 }
    )
  })

  it('offers Open anyway once Try again failed too, which opens on the remembered profile', async () => {
    localStorage.setItem('currentProfileId', '3')
    profiles = () => Promise.resolve(json({ error: 'Service unavailable' }, 503))
    await start()
    await expectFailure('server', 'Token Circles hit a problem')

    byTestId('boot-failure-retry')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('boot-failure-open-anyway')).not.toBeNull()
      },
      { timeout: 4000 }
    )
    byTestId('boot-failure-open-anyway')!.click()
    await expectApp()
    await vi.waitFor(
      () => {
        expect(byTestId('connection-notice')?.textContent).toBe(
          "Token Circles isn't answering right now. Your account loads once it does."
        )
      },
      { timeout: 4000 }
    )
    expect(localStorage.getItem('currentProfileId')).toBe('3')
  })
})
