/**
 * Every Dashboard widget sits in its own WidgetBoundary: the guard that keeps it so.
 *
 * A widget without one takes the page down with it the first time its read fails or it throws
 * while drawing, which is how one refused read replaced the whole Dashboard with an error. This
 * fails for a widget added to the catalog (core/dashboardWidgets.ts), the deck or the charts row
 * without a boundary of its own, and for anything placed straight on the page that is neither a
 * boundary nor the page's own frame (header, period bar, Show more).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import {
  ALL_WIDGET_IDS,
  DEFAULT_WIDGET_ORDER,
  WIDGET_STORAGE_KEY,
} from '../../core/dashboardWidgets'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { workerFetch } from './dashboardFixtures'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

/** On the page but not in the catalog: each still has a boundary of its own. */
const OUTSIDE_THE_CATALOG = ['next-step', 'chart-net-worth', 'chart-cash-flow', 'trace']

/** The page's frame, which holds no data of its own. */
const FRAME = ['dashboard-header', 'dashboard-show-more']

/** Groups whose every child must be a widget in its own boundary. */
const GROUPS = ['dashboard-overview-deck', 'dashboard-charts']

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../Dashboard')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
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
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}

const boundaries = (id: string) => host.querySelectorAll(`[data-widget-boundary="${id}"]`)
const isBoundary = (el: Element) => el.hasAttribute('data-widget-boundary')
const describeEl = (el: Element) =>
  `<${el.tagName.toLowerCase()} data-test-id="${el.getAttribute('data-test-id') ?? ''}" class="${el.getAttribute('class') ?? ''}">`

describe('every Dashboard widget has its own boundary', () => {
  it.each(DEFAULT_WIDGET_ORDER)('%s, from the catalog', async (id) => {
    await mountDashboard()
    expect(boundaries(id), `${id} is drawn in exactly one WidgetBoundary`).toHaveLength(1)
  })

  it.each(OUTSIDE_THE_CATALOG)('%s, outside the catalog', async (id) => {
    await mountDashboard()
    expect(boundaries(id), `${id} is drawn in exactly one WidgetBoundary`).toHaveLength(1)
  })

  it('places nothing on the page outside a boundary but its frame', async () => {
    await mountDashboard()
    const page = host.querySelector('[data-test-id="dashboard-container"]')!
    const loose = Array.from(page.children).filter((el) => {
      if (isBoundary(el)) return false
      const testId = el.getAttribute('data-test-id') ?? ''
      if (FRAME.includes(testId)) return false
      if (el.querySelector('[data-test-id="period-bar"]')) return false
      if (GROUPS.includes(testId)) return false
      return true
    })
    expect(loose.map(describeEl), 'drawn outside every WidgetBoundary').toEqual([])
  })

  it.each(GROUPS)('holds only boundaries in %s', async (group) => {
    await mountDashboard()
    const container = host.querySelector(`[data-test-id="${group}"]`)!
    const loose = Array.from(container.children).filter((el) => !isBoundary(el))
    expect(loose.map(describeEl), `${group} holds a widget with no boundary`).toEqual([])
  })
})
