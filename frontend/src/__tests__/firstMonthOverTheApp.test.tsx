/**
 * The app under the example month, which covers it: its shell is inert, and its own keys sleep.
 * Ctrl+K and "?" opened the quick entry and the list of keys behind the month, and whoever left it
 * found them standing open over the Dashboard.
 */
import { deleteDB } from 'idb'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setIsQuickAddOpen, setLoading, setPage, setProfiles, useAppState } from '../core/appStore'
import { closeFirstMonth, openFirstMonth } from '../core/firstMonth'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))
vi.mock('../features/firstMonth/FirstMonth', () => ({
  default: () => <div role="dialog" data-test-id="stub-month" />,
}))

const state = useAppState()
let host: HTMLDivElement
let dispose: () => void

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  await deleteDB('finance-manager')
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  setProfiles([])
  setPage('dashboard')
  setLoading(true)
  setIsQuickAddOpen(false)
  localStorage.setItem('finance_storage_mode', 'serverless')
  for (const [key, value] of onboardingDecided(['local'])) localStorage.setItem(key, value)
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  closeFirstMonth()
  dispose()
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const ctrlK = async () => {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
  )
  await new Promise((done) => setTimeout(done, 0))
}

it("the app's keys and its shell sleep while the month is open", async () => {
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  const shell = () => host.querySelector<HTMLElement>('[data-test-id="app-shell"]')
  await vi.waitFor(
    () => {
      expect(shell()).not.toBeNull()
    },
    { timeout: 20_000 }
  )

  await openFirstMonth()
  expect(host.querySelector('[data-test-id="stub-month"]')).not.toBeNull()
  expect(shell()!.hasAttribute('inert') || shell()!.inert).toBe(true)
  await ctrlK()
  expect(state.isQuickAddOpen).toBe(false)

  closeFirstMonth()
  await ctrlK()
  expect(state.isQuickAddOpen).toBe(true)
}, 30_000)
