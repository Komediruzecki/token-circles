/**
 * Open anyway, then a session that ended (round 3 of #894, finding 5). After Open anyway the profile
 * list is read again until a read answers; one answered 401 (the session expired, or Sign out
 * everywhere ran elsewhere) goes to sign-in, as start-up's own read does, instead of reading again
 * every minute for good. From the review's probe, which reuses the Sign out harness.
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

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const ACCOUNT = {
  id: 1,
  email: 'sample.person@example.invalid',
  email_verified: 1,
  auth_provider: 'password',
}
const PROFILES = [{ id: 3, name: 'Sample Household', user_id: 1 }]

/** The one session this browser holds: valid until a logout reaches the Worker. */
let sessionValid = true
/** Whether the Worker answers anything but the sign-in check. */
let workerUp = false
/** /api/profiles reads the Worker answered 401. */
let profileReads401 = 0

function worker() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') {
      return sessionValid ? json(ACCOUNT) : json({ error: 'Unauthorized' }, 401)
    }
    if (!workerUp) return json({ error: 'Service unavailable' }, 503)
    if (path === '/api/auth/logout') {
      sessionValid = false
      return json({ ok: true })
    }
    if (!sessionValid) {
      if (path === '/api/profiles') profileReads401 += 1
      return json({ error: 'Unauthorized' }, 401)
    }
    if (path === '/api/profiles') return json(PROFILES)
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    return json([])
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  sessionValid = true
  workerUp = false
  localStorage.clear()
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
  Element.prototype.scrollIntoView = () => {}
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => true)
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

/** A page load: fresh modules, the same localStorage, every deadline cut to 150 ms. */
async function load() {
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

describe('Open anyway, then the Worker answers 401', () => {
  it('goes to sign-in, and stops saying Token Circles is not answering', async () => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    localStorage.setItem('finance-screen', 'app')
    localStorage.setItem('currentProfileId', '3')
    for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)

    await load()
    await vi.waitFor(
      () => {
        expect(byTestId('boot-failure')?.dataset.kind).toBe('server')
      },
      { timeout: 4000 }
    )
    byTestId('boot-failure-retry')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('boot-failure-open-anyway')).not.toBeNull()
      },
      { timeout: 4000 }
    )
    byTestId('boot-failure-open-anyway')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('app-shell')).not.toBeNull()
      },
      { timeout: 4000 }
    )

    // The Worker answers again, but this session has ended meanwhile.
    workerUp = true
    sessionValid = false
    // The list is read again 5 s after Open anyway.
    await new Promise((done) => setTimeout(done, 6500))

    const notice = byTestId('connection-notice')?.textContent ?? null
    expect(notice).not.toBe(
      "Token Circles isn't answering right now. Your account loads once it does."
    )
    expect(profileReads401, 'a profile reread was answered 401').toBeGreaterThan(0)
    expect(byTestId('sign-in-screen')).not.toBeNull()
  }, 20_000)
})
