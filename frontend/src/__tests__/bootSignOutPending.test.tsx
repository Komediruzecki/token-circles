/**
 * Sign out on the boot failure screen ends the session for good (round 3 of #894, finding 1).
 *
 * The button shows when Token Circles is not answering, and the session cookie is httpOnly: only
 * the Worker's answer to the logout clears it. So the sign-out is written down before it is sent and
 * sent until it lands (core/pendingSignOut.ts), and the next start sends it before it trusts the
 * session: once the Worker answers, the account that signed out does not open again. And a logout
 * that hangs is no change to data: the sign-in screen never says "Still saving your change".
 *
 * The mock Worker keeps one session, ended only when a logout reaches it. From the review's probe.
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
/** The logout never answers at all, as on a connection that holds requests. */
let logoutHangs = false
let logoutsReceived = 0

function worker() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') {
      return sessionValid ? json(ACCOUNT) : json({ error: 'Unauthorized' }, 401)
    }
    if (path === '/api/auth/logout' && logoutHangs) return new Promise<Response>(() => {})
    if (!workerUp) return json({ error: 'Service unavailable' }, 503)
    if (path === '/api/auth/logout') {
      logoutsReceived += 1
      sessionValid = false
      return json({ ok: true })
    }
    if (!sessionValid) return json({ error: 'Unauthorized' }, 401)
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
  logoutHangs = false
  logoutsReceived = 0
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

describe('Sign out on the boot failure screen', () => {
  it('signs the account out for good, even when the Worker did not hear the logout', async () => {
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
    byTestId('boot-failure-sign-out')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('sign-in-screen')).not.toBeNull()
      },
      { timeout: 4000 }
    )
    // Give the logout every chance it gets in this tab (its cap is cut to 150 ms here).
    await new Promise((done) => setTimeout(done, 600))

    // Later the Worker answers again, and Token Circles is opened on this device: a reload, or the
    // next person to pick the phone up.
    dispose?.()
    dispose = undefined
    host.replaceChildren()
    vi.resetModules()
    workerUp = true
    await load()
    await new Promise((done) => setTimeout(done, 1500))

    expect(logoutsReceived, 'the next start sent the sign-out first').toBeGreaterThan(0)
    expect(byTestId('app-shell'), 'the signed-out account opens again').toBeNull()
    expect(byTestId('sign-in-screen')).not.toBeNull()
  })

  it('does not tell the person who signed out that their change is still saving', async () => {
    logoutHangs = true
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
    byTestId('boot-failure-sign-out')!.click()
    await vi.waitFor(
      () => {
        expect(byTestId('sign-in-screen')).not.toBeNull()
      },
      { timeout: 4000 }
    )
    // Past STILL_SAVING_MS (cut to 150 ms here, like the cap) with the logout still unanswered.
    await new Promise((done) => setTimeout(done, 800))
    const notice = byTestId('connection-notice')?.textContent ?? null
    expect(notice ?? '').not.toContain('Still saving your change')
  })
})
