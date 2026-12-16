/**
 * A Dashboard card that throws while drawing stays in its own place.
 *
 * Every card on the redesigned Dashboard (features/dashboardRedesign) sits in its own
 * WidgetBoundary (components/WidgetBoundary.tsx): DashboardCard puts one around itself, and the
 * widgets that are not DashboardCards (the badge strip, Your next step, the savings gauge) get one
 * where the page places them. A card that throws shows "Something went wrong showing this. Try
 * again." in its own place, and the rest of the page keeps its data. Without them the throw
 * escaped to the App's page boundary (App.tsx, PageFailure), which replaced every card on the page.
 *
 * Here the badge strip, a card on Overview by default, throws a TypeError as it renders. The page
 * must keep its header and every other card's data, and the TypeError's text must stay off the
 * screen.
 */
import { ErrorBoundary } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { workerFetch } from './dashboardFixtures'
import type * as Charts from '../../components/charts'
import type * as SavingsGaugeModule from '../../components/Dashboard/SavingsGauge'
import type * as NextStepModule from '../../components/guidance/DashboardNextStep'

const strip = vi.hoisted(() => ({ broken: true }))
const bars = vi.hoisted(() => ({ broken: false }))
/** The widgets that are not DashboardCards, each set to throw by the test that needs it. */
const widgets = vi.hoisted(() => ({ nextStep: false, savingsGauge: false }))

vi.mock('../dashboardRedesign/OverviewBadgeStrip', () => ({
  default: () => {
    if (strip.broken) throw new TypeError("Cannot read properties of undefined (reading 'rate')")
    return <section data-test-id="badge-rail">Badges</section>
  },
}))
// The ranked bars inside Where it went, a DashboardCard on Overview.
vi.mock('../../components/charts', async (importOriginal) => {
  const original = await importOriginal<typeof Charts>()
  return {
    ...original,
    RankedBars: (props: Parameters<typeof original.RankedBars>[0]) => {
      if (bars.broken) throw new TypeError("Cannot read properties of undefined (reading 'amount')")
      return original.RankedBars(props)
    },
  }
})
vi.mock('../../components/guidance/DashboardNextStep', async (importOriginal) => {
  const original = await importOriginal<typeof NextStepModule>()
  return {
    default: (props: Parameters<typeof original.default>[0]) => {
      if (widgets.nextStep)
        throw new TypeError("Cannot read properties of undefined (reading 'step')")
      return original.default(props)
    },
  }
})
vi.mock('../../components/Dashboard/SavingsGauge', async (importOriginal) => {
  const original = await importOriginal<typeof SavingsGaugeModule>()
  return {
    default: (props: Parameters<typeof original.default>[0]) => {
      if (widgets.savingsGauge) {
        throw new TypeError("Cannot read properties of undefined (reading 'rate')")
      }
      return original.default(props)
    },
  }
})
vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../dashboardRedesign/DashboardRedesign')
}, 60_000)

beforeEach(() => {
  __resetDataVersionsForTest()
  strip.broken = true
  bars.broken = false
  widgets.nextStep = false
  widgets.savingsGauge = false
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  history.replaceState(null, '', '#dashboard')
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
  setPeriod({ mode: 'month', year: 2026, month: 8 })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

async function mountDashboard(focus = 'overview') {
  localStorage.setItem('dashboard_focus', focus)
  setPage('dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  // The App's page boundary stands around the page: whatever escapes the cards lands there.
  dispose = render(
    () => (
      <ErrorBoundary fallback={<p data-test-id="escaped-the-widgets">The page gave way</p>}>
        <Dashboard />
      </ErrorBoundary>
    ),
    host
  )
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('a Dashboard card that throws while drawing', () => {
  it('stays in its own place and leaves the rest of the page alone', async () => {
    await mountDashboard()

    expect(host.querySelector('[data-test-id="escaped-the-widgets"]')).toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-metrics"]')?.textContent).toContain(
      '4,321.50'
    )
    expect(host.textContent).not.toContain('Cannot read properties')
    expect(host.textContent).not.toContain('TypeError')
    expect(host.querySelector('[data-test-id="widget-failure-badges"]')?.textContent).toContain(
      'Something went wrong showing this.'
    )
  })

  it('draws again from its own Try again', async () => {
    await mountDashboard()
    strip.broken = false
    host.querySelector<HTMLButtonElement>('[data-test-id="widget-retry-badges"]')!.click()
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))

    expect(host.querySelector('[data-test-id="widget-failure-badges"]')).toBeNull()
    expect(host.querySelector('[data-test-id="badge-rail"]')).not.toBeNull()
  })
})

describe('a DashboardCard whose content throws while drawing', () => {
  it('shows the failure in that card alone', async () => {
    strip.broken = false
    bars.broken = true
    await mountDashboard()

    expect(host.querySelector('[data-test-id="escaped-the-widgets"]')).toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-metrics"]')?.textContent).toContain(
      '4,321.50'
    )
    expect(host.querySelector('[data-test-id="badge-rail"]')).not.toBeNull()
    const failure = host.querySelector('[data-widget-failure="broken"]')
    expect(failure?.textContent).toContain('Where it went')
    expect(failure?.textContent).toContain('Something went wrong showing this.')
    expect(host.textContent).not.toContain('Cannot read properties')
  })
})

describe.each([
  { id: 'next-step', focus: 'overview', breaks: 'nextStep' },
  { id: 'progress-next-steps', focus: 'progress', breaks: 'nextStep' },
  { id: 'savings-gauge', focus: 'wealth', breaks: 'savingsGauge' },
] as const)('$id, when it throws while drawing ($focus)', ({ id, focus, breaks }) => {
  it('shows the failure in its own place and leaves the page alone', async () => {
    strip.broken = false
    widgets[breaks] = true
    await mountDashboard(focus)

    expect(host.querySelector('[data-test-id="escaped-the-widgets"]')).toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-header"]')).not.toBeNull()
    expect(host.querySelector(`[data-test-id="widget-failure-${id}"]`)?.textContent).toContain(
      'Something went wrong showing this.'
    )
    expect(host.textContent).not.toContain('Cannot read properties')
  })
})
