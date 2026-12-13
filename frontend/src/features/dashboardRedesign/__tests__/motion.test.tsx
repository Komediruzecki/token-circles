import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AnimatedFigure, { FIGURE_WAIT_HOLD_MS } from '../AnimatedFigure'
import DashboardCard, { CARD_LOADING_HOLD_MS, CARD_LOADING_STALL_MS } from '../DashboardCard'
import OverviewHero, { resetHeroDrawState } from '../OverviewHero'

let dispose: (() => void) | undefined

beforeEach(() => {
  resetHeroDrawState()
  document.body.innerHTML = ''
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('Dashboard redesign motion primitives (PR 4)', () => {
  it('holds loading blocks for 100 ms so fast (50 ms) data never paints a skeleton', () => {
    vi.useFakeTimers()
    const [loading, setLoading] = createSignal(true)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <DashboardCard title="Summary" loading={loading()} minBodyHeight={220}>
          <div data-test-id="live-body">Live figures</div>
        </DashboardCard>
      ),
      host
    )

    // At 50 ms (inside the 100 ms hold): zero loading blocks painted.
    vi.advanceTimersByTime(50)
    expect(host.querySelector('[data-loading-blocks="true"]')).toBeNull()
    expect(host.querySelector('[data-loading-hold="true"]')).not.toBeNull()

    setLoading(false)
    expect(host.querySelector('[data-loading-blocks="true"]')).toBeNull()
    expect(host.querySelector('[data-test-id="live-body"]')?.textContent).toBe('Live figures')
  })

  it('shows loading blocks after 100 ms and stops with Retry notice at 12 s', () => {
    vi.useFakeTimers()
    const retry = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <DashboardCard title="Hero" loading={true} loadingVariant="plot" onRetry={retry}>
          <div>Chart</div>
        </DashboardCard>
      ),
      host
    )

    vi.advanceTimersByTime(CARD_LOADING_HOLD_MS + 10)
    expect(host.querySelector('[data-loading-blocks="true"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="card-stalled-note"]')).toBeNull()

    vi.advanceTimersByTime(CARD_LOADING_STALL_MS)
    const stalled = host.querySelector('[data-test-id="card-stalled-note"]')
    expect(stalled?.textContent).toContain('Still loading. Check your connection, or try again.')
    const btn = stalled?.querySelector('button')
    btn?.click()
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('cross-fades changed figures in 120 ms, leaves unchanged figures still, and blocks after 100 ms wait', () => {
    vi.useFakeTimers()
    const animateSpy = vi.fn()
    const [val, setVal] = createSignal('€5,207.17')
    const [waiting, setWaiting] = createSignal(false)

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <AnimatedFigure value={val()} waiting={waiting()} testId="fig" />, host)

    const span = host.querySelector('[data-test-id="fig"] > span') as HTMLElement
    span.animate = animateSpy

    // Same value -> zero animations.
    setVal('€5,207.17')
    expect(animateSpy).not.toHaveBeenCalled()

    // New value -> 120 ms opacity fade in place, text is verbatim new value.
    setVal('€4,100.00')
    expect(animateSpy).toHaveBeenCalledTimes(1)
    expect(animateSpy.mock.calls[0]![0]).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(animateSpy.mock.calls[0]![1]).toMatchObject({ duration: 120 })
    expect(host.querySelector('[data-test-id="fig"]')?.textContent).toBe('€4,100.00')

    // Waiting > 100 ms replaces old figure with a loading block.
    setWaiting(true)
    vi.advanceTimersByTime(50)
    expect(host.querySelector('[data-figure-waiting]')).toBeNull()
    vi.advanceTimersByTime(FIGURE_WAIT_HOLD_MS)
    expect(host.querySelector('[data-figure-waiting]')).not.toBeNull()
  })

  it('draws the hero chart once per visit and cross-fades on row switch', () => {
    const [metric, setMetric] = createSignal<'kept' | 'networth'>('kept')
    const host = document.createElement('div')
    document.body.append(host)
    const chartData = {
      months: [{ month: '2026-12', income: 5461.12, expense: 253.95 }],
      labels: ['Dec'],
      monthlyLabels: ['Dec'],
      income: [5461.12],
      expenses: [253.95],
      netWorth: [171638.17],
    }

    dispose = render(
      () => (
        <OverviewHero
          metric={metric()}
          periodLabel="December 2026"
          income={5461.12}
          expenses={253.95}
          kept={5207.17}
          netWorth={171638.17}
          monthlyData={chartData}
          loading={false}
          error={null}
          onRetry={() => undefined}
          onMonthTrace={() => undefined}
        />
      ),
      host
    )

    // First visit with real data enables the 320 ms draw once.
    expect(
      host.querySelector('[data-hero-animate-draw]')?.getAttribute('data-hero-animate-draw')
    ).toBe('true')

    // Switching row turns off draw (uses 120 ms cross-fade instead).
    setMetric('networth')
    expect(
      host.querySelector('[data-hero-animate-draw]')?.getAttribute('data-hero-animate-draw')
    ).toBe('false')

    // Remounting in the same visit does NOT replay the first-visit draw.
    dispose()
    host.innerHTML = ''
    dispose = render(
      () => (
        <OverviewHero
          metric="kept"
          periodLabel="December 2026"
          income={5461.12}
          expenses={253.95}
          kept={5207.17}
          netWorth={171638.17}
          monthlyData={chartData}
          loading={false}
          error={null}
          onRetry={() => undefined}
          onMonthTrace={() => undefined}
        />
      ),
      host
    )
    expect(
      host.querySelector('[data-hero-animate-draw]')?.getAttribute('data-hero-animate-draw')
    ).toBe('false')
  })
})
