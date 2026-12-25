/**
 * The left and right arrows move the period on every page, and leave it alone behind an open sheet: a
 * figure's drawer or an entry's sheet is of the period it was opened from. The real App, with a
 * stand-in Worker and page. Every name is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles, useAppState } from '../core/appStore'
import { period, setPeriod } from '../core/periodStore'
import { urlOf } from '../features/__tests__/dashboardFixtures'
import { dialogFocus } from '../utils/dialogFocus'
import { monthPeriod } from '../utils/period'

// A stand-in page with a sheet of its own: the App around it is under test.
vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const PROFILES = [
  { id: 1, name: 'Sam Sample', created_at: '2026-01-01T00:00:00.000Z', is_owner: 1 },
]
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
const worker = async (input: RequestInfo | URL) => {
  const path = urlOf(input).pathname
  if (path === '/api/auth/me') return json({ id: 1, username: 'sam', role: 'user' })
  if (path === '/api/profiles') return json(PROFILES)
  if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
  return json([])
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
let shutSheet: (() => void) | undefined

beforeAll(async () => {
  await import('../App')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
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
  vi.stubGlobal('fetch', vi.fn(worker))
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  host = document.createElement('div')
  document.body.appendChild(host)
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  await vi.waitFor(
    () => {
      expect(useAppState().currentProfile?.id).toBe(1)
      expect(document.querySelector('[data-test-id="stub-dashboard"]')).not.toBeNull()
    },
    { timeout: 10_000 }
  )
  setPeriod(monthPeriod(2026, 10))
}, 60_000)

afterEach(() => {
  shutSheet?.()
  shutSheet = undefined
  dispose?.()
  dispose = undefined
  host.remove()
  setPage('dashboard')
  vi.unstubAllGlobals()
  localStorage.clear()
})

const press = (key: string) => {
  ;(document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  )
}
const openSheet = () => {
  const at = document.createElement('div')
  document.body.appendChild(at)
  const drop = render(
    () => (
      <div ref={dialogFocus} role="dialog" aria-modal="true" aria-label="Income">
        <button type="button">Close</button>
      </div>
    ),
    at
  )
  shutSheet = () => {
    drop()
    at.remove()
  }
}

describe('the arrow keys', () => {
  it('move the period on a page, and not behind an open sheet', () => {
    press('ArrowLeft')
    expect(period()).toMatchObject(monthPeriod(2026, 9))

    openSheet()
    press('ArrowLeft')
    press('ArrowRight')
    press('ArrowRight')
    expect(period()).toMatchObject(monthPeriod(2026, 9))

    shutSheet!()
    shutSheet = undefined
    press('ArrowRight')
    expect(period()).toMatchObject(monthPeriod(2026, 10))
  })
})
