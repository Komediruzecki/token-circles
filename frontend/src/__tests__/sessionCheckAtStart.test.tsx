/**
 * Who is signed in, asked at start-up: only the Worker's own "no session" signs a person out.
 *
 * `GET /api/auth/me` answering 500, or getting no answer at all, used to read as signed out, so
 * one server hiccup or a dropped connection put a signed-in person on the sign-in screen. Now a
 * 401 or a 403 is signed out; anything else keeps a browser that was on the app in the app, says
 * so in the connection notice, and asks again until it gets an answer. A browser that was on the
 * sign-in screen last time gets the sign-in screen.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles } from '../core/appStore'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** How the Worker answers `/api/auth/me` in each case; every other read answers empty. */
let me: () => Promise<Response>

function worker() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') return me()
    if (path === '/api/profiles') return json([])
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    return json([])
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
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
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

/** Start the app in account mode, last on `screen`, and wait for start-up to settle. */
async function start(screen: 'app' | 'signed-out' | null) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  if (screen !== null) localStorage.setItem('finance-screen', screen)
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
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
  await vi.waitFor(
    () => {
      const shown =
        host.querySelector('[data-test-id="app-shell"]') ??
        host.querySelector('[data-test-id="sign-in-screen"]')
      expect(shown).not.toBeNull()
    },
    { timeout: 5000 }
  )
}

const screenShown = () =>
  host.querySelector('[data-test-id="sign-in-screen"]')
    ? 'sign-in'
    : host.querySelector('[data-test-id="app-shell"]')
      ? 'app'
      : 'nothing'
const notice = () => host.querySelector('[data-test-id="connection-notice"]')?.textContent ?? ''

describe('the sign-in check at start-up', () => {
  it('keeps a signed-in browser in the app when the Worker answers 500, and says why', async () => {
    me = async () => Promise.resolve(json({ error: 'D1_ERROR: database is locked' }, 500))
    await start('app')

    expect(screenShown()).toBe('app')
    await vi.waitFor(() => {
      expect(notice()).toBe(
        "Token Circles isn't answering right now. Your account loads once it does."
      )
    })
  })

  it('keeps it in the app when the request gets no answer at all', async () => {
    me = async () => Promise.reject(new TypeError('Failed to fetch'))
    await start('app')

    expect(screenShown()).toBe('app')
  })

  it('keeps it in the app for a 503 from a Worker that is starting', async () => {
    me = async () => Promise.resolve(json({ error: 'Service unavailable' }, 503))
    await start('app')

    expect(screenShown()).toBe('app')
  })

  it('signs out on a 401, the Worker saying there is no session', async () => {
    me = async () => Promise.resolve(json({ error: 'Unauthorized' }, 401))
    await start('app')

    expect(screenShown()).toBe('sign-in')
  })

  it('signs out on a 403 too', async () => {
    me = async () => Promise.resolve(json({ error: 'Forbidden' }, 403))
    await start('app')

    expect(screenShown()).toBe('sign-in')
  })

  // Review of #878: with no screen on record (a first visit, or after Clear Local Storage) the
  // app opened on trust, an empty shell saying "Your account loads once it does".
  it('gives a browser with no screen on record the sign-in screen when nothing answers', async () => {
    me = async () => Promise.resolve(json({ error: 'internal' }, 500))
    await start(null)

    expect(screenShown()).toBe('sign-in')
  })

  it('gives a browser that was signed out the sign-in screen, whatever the Worker answers', async () => {
    me = async () => Promise.resolve(json({ error: 'internal' }, 500))
    await start('signed-out')

    expect(screenShown()).toBe('sign-in')
  })
})
