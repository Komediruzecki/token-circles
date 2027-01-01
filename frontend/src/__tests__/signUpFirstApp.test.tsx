/**
 * Somebody asks for a new account, and the app opens signed in, because the session from before is
 * still good. The sign-in screen never came, so the form they asked for must not come later either,
 * once they have signed out (core/signUpFirst.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setLoading, setPage, setProfiles } from '../core/appStore'
import { askForSignUp, takeSignUpFirst } from '../core/signUpFirst'
import { urlOf } from '../features/__tests__/dashboardFixtures'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const SAM = { id: 1, name: 'Sam Sample', created_at: '2026-01-01T00:00:00.000Z', is_owner: 1 }
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

let host: HTMLDivElement
let dispose: () => void

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') return json({ id: 1, username: 'sam', role: 'user' })
    return json(path === '/api/profiles' ? [SAM] : [])
  })
  setProfiles([])
  setPage('dashboard')
  setLoading(true)
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  dispose()
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

it('a start that is signed in forgets that a new account was asked for', async () => {
  askForSignUp()
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  await vi.waitFor(
    () => {
      expect(host.querySelector('[data-test-id="stub-dashboard"]')).not.toBeNull()
    },
    { timeout: 20_000 }
  )
  expect(takeSignUpFirst()).toBe(false)
}, 30_000)
