/**
 * "Is it you?" is asked of the person who is signed in (core/reauth.ts). When their session ends
 * with the question open, the question and the request that waits for it end too: neither is there
 * for whoever signs in next on this tab.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const requests: string[] = []
let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  requests.length = 0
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
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = urlOf(input).pathname
      requests.push(`${init?.method ?? 'GET'} ${path}`)
      if (path === '/api/auth/me') {
        return Promise.resolve(
          json({ id: 1, email: 'maya@example.com', email_verified: 1, has_password: true })
        )
      }
      if (path === '/api/auth/logout-all') {
        return Promise.resolve(
          json({ error: 'Sign in again to do this.', code: 'REAUTH_REQUIRED' }, 403)
        )
      }
      if (path === '/api/settings') {
        return Promise.resolve(json({ currency: 'EUR', locale: 'en-US' }))
      }
      return Promise.resolve(json([]))
    })
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  ;(await import('../core/connectivity')).__resetConnectivityForTest()
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

const shown = (testId: string) => document.querySelector(`[data-test-id="${testId}"]`)

it('ends with the session it was asked in, and its request with it', async () => {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('finance-screen', 'app')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  const [{ App }, { apiFetch }, { isCancelled }, { reauthQuestion }] = await Promise.all([
    import('../App'),
    import('../core/apiFetch'),
    import('../core/apiError'),
    import('../core/reauth'),
  ])
  dispose = render(() => <App />, host)
  await vi.waitFor(() => {
    expect(shown('app-shell')).not.toBeNull()
  })

  const ended = apiFetch('/api/auth/logout-all', { method: 'POST' }).then(
    () => 'answered',
    (error: unknown) => (isCancelled(error) ? 'cancelled' : 'failed')
  )
  await vi.waitFor(() => {
    expect(shown('reauth-dialog')).not.toBeNull()
  })

  window.dispatchEvent(new Event('auth:required'))
  await vi.waitFor(() => {
    expect(shown('sign-in-screen')).not.toBeNull()
  })
  expect(shown('reauth-dialog')).toBeNull()
  expect(reauthQuestion()).toBeNull()
  expect(await ended).toBe('cancelled')
  expect(requests.filter((r) => r === 'POST /api/auth/logout-all')).toHaveLength(1)
})
