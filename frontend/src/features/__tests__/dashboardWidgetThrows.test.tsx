/**
 * A widget that throws while drawing stays a box in its own place.
 *
 * The failure tests make reads fail; this makes a widget itself break, the other way one card used
 * to take the whole Dashboard down. The savings gauge throws a TypeError as it renders: its place
 * shows that it could not be shown, with Try again, the TypeError's text stays off the screen, and
 * every other widget renders with its data.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { ALL_WIDGET_IDS, WIDGET_STORAGE_KEY } from '../../core/dashboardWidgets'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { DATA_PROBES, workerFetch } from './dashboardFixtures'

const gauge = vi.hoisted(() => ({ broken: true }))

vi.mock('../../components/Dashboard/SavingsGauge', () => ({
  default: () => {
    if (gauge.broken) throw new TypeError("Cannot read properties of undefined (reading 'rate')")
    return <section data-test-id="savings-gauge">Savings rate</section>
  },
}))
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../Dashboard')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  gauge.broken = true
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify({ visibleWidgets: ALL_WIDGET_IDS }))
  localStorage.setItem('dashboard_showMore', '1')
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
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal('fetch', vi.fn(workerFetch(() => null)))
  setPeriod({ mode: 'month', year: 2026, month: 9, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function mountDashboard() {
  setPage('dashboard')
  const { default: Dashboard } = await import('../Dashboard')
  dispose = render(() => <Dashboard />, host)
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

const boundary = (id: string) => host.querySelector<HTMLElement>(`[data-widget-boundary="${id}"]`)

describe('a widget that throws while drawing', () => {
  it('shows its own failure and leaves every other widget alone', async () => {
    await mountDashboard()

    const failure = boundary('savings-gauge')!.querySelector<HTMLElement>('[data-widget-failure]')
    expect(failure).not.toBeNull()
    expect(failure!.dataset.widgetFailure).toBe('broken')
    expect(failure!.textContent).toContain('Something went wrong showing this. Try again.')
    expect(host.querySelector('[data-test-id="widget-retry-savings-gauge"]')).not.toBeNull()
    expect(host.textContent).not.toContain('Cannot read properties')
    expect(host.textContent).not.toContain('TypeError')

    for (const [id, probe] of Object.entries(DATA_PROBES)) {
      if (id === 'savings-gauge') continue
      expect(boundary(id)!.querySelector('[data-widget-failure]'), id).toBeNull()
      expect(boundary(id)!.textContent, id).toContain(probe)
    }
  })

  it('draws it again on Try again once it no longer throws', async () => {
    await mountDashboard()
    gauge.broken = false
    host.querySelector<HTMLButtonElement>('[data-test-id="widget-retry-savings-gauge"]')!.click()
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))

    expect(boundary('savings-gauge')!.querySelector('[data-widget-failure]')).toBeNull()
    expect(
      boundary('savings-gauge')!.querySelector('[data-test-id="savings-gauge"]')
    ).not.toBeNull()
  })
})
