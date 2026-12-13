/**
 * Guards for Chart.js wrapper hygiene (PR 0):
 * - Emulated prefers-reduced-motion disables animations in both Chart and ChartWrapper.
 * - Partial options (like Income vs Expenses' `{ scales: { y: { grace: '10%' } } }`) merge over
 *   defaults so themed tick/grid/legend colours and currency tick formatting are kept.
 * - Default y-axis ticks use the app's base currency format rather than bare `toLocaleString()`.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyReducedMotion, formatChartCurrencyTick, mergeChartOptions } from '../chartHygiene'

const fake = vi.hoisted(() => {
  class FakeChart {
    static readonly defaults = {
      font: { family: 'default' },
      plugins: { tooltip: {} as Record<string, unknown> },
    }
    static readonly configs: Array<{ options?: Record<string, unknown> }> = []
    options: Record<string, unknown>
    data: unknown
    constructor(_ctx: unknown, config: { options?: Record<string, unknown>; data?: unknown }) {
      this.options = config.options ?? {}
      this.data = config.data
      FakeChart.configs.push(config)
    }
    destroy() {}
    update() {}
  }
  return { FakeChart }
})
vi.mock('chart.js/auto', () => ({ default: fake.FakeChart }))

import Chart from '../Chart'
import ChartWrapper from '../ChartWrapper'

const DATA = {
  labels: ['Income', 'Expenses', 'Net'],
  datasets: [{ label: 'Amount', data: [1, 2, 3] }],
}

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    }))
  )
}

let dispose: (() => void) | undefined

function mount(view: () => unknown) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(view as never, host)
}

beforeEach(() => {
  fake.FakeChart.configs.length = 0
  localStorage.clear()
  document.documentElement.setAttribute('data-theme', 'dark')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  stubReducedMotion(false)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-theme')
})

describe('chartHygiene helpers', () => {
  it('merges nested plain objects while letting caller values win', () => {
    const merged = mergeChartOptions(
      {
        scales: {
          x: { ticks: { color: '#9fb0d6' } },
          y: { ticks: { color: '#9fb0d6', callback: () => 'default' }, grid: { color: '#26324f' } },
        },
        plugins: { legend: { display: true, position: 'top' } },
      },
      {
        scales: { y: { grace: '10%' } },
        plugins: { legend: { display: false } },
      }
    ) as {
      scales: {
        x: { ticks: { color: string } }
        y: {
          grace: string
          ticks: { color: string; callback: () => string }
          grid: { color: string }
        }
      }
      plugins: { legend: { display: boolean; position: string } }
    }

    expect(merged.scales.y.grace).toBe('10%')
    expect(merged.scales.y.ticks.color).toBe('#9fb0d6')
    expect(merged.scales.y.ticks.callback()).toBe('default')
    expect(merged.scales.y.grid.color).toBe('#26324f')
    expect(merged.scales.x.ticks.color).toBe('#9fb0d6')
    expect(merged.plugins.legend).toEqual({ display: false, position: 'top' })
  })

  it('disables animations when reduced motion is active and preserves them otherwise', () => {
    const base = { animation: { duration: 750 } }
    expect(applyReducedMotion(base, false)).toBe(base)
    const off = applyReducedMotion(base, true)
    expect(off.animation).toBe(false)
    expect((off as { animations?: unknown }).animations).toBe(false)
  })

  it('formats currency ticks in the user base currency with no negative zero', () => {
    expect(formatChartCurrencyTick(1200)).toBe('€1,200')
    expect(formatChartCurrencyTick(-0.1)).toBe('€0')
    localStorage.setItem('localCurrency', 'USD')
    expect(formatChartCurrencyTick(2500)).toBe('$2,500')
  })
})

describe('ChartWrapper and Chart runtime guards', () => {
  it('keeps themed tick colours and currency tick formatting when caller passes partial options', async () => {
    document.documentElement.style.setProperty('--chart-text', '#9fb0d6')
    document.documentElement.style.setProperty('--chart-grid', '#26324f')
    mount(() => (
      <ChartWrapper type="bar" data={DATA} options={{ scales: { y: { grace: '10%' } as never } }} />
    ))
    await vi.waitFor(() => {
      expect(fake.FakeChart.configs).toHaveLength(1)
    })

    const opts = fake.FakeChart.configs[0].options as {
      scales: {
        x: { ticks: { color: string } }
        y: { grace: string; ticks: { color: string; callback: (v: number) => string } }
      }
    }
    expect(opts.scales.y.grace).toBe('10%')
    expect(opts.scales.y.ticks.color).toBe('#9fb0d6')
    expect(opts.scales.x.ticks.color).toBe('#9fb0d6')
    expect(opts.scales.y.ticks.callback(5400)).toBe('€5,400')
    document.documentElement.style.removeProperty('--chart-text')
    document.documentElement.style.removeProperty('--chart-grid')
  })

  it('sets animation: false on ChartWrapper under prefers-reduced-motion: reduce', async () => {
    stubReducedMotion(true)
    mount(() => <ChartWrapper type="line" data={DATA} options={{ animation: { duration: 600 } }} />)
    await vi.waitFor(() => {
      expect(fake.FakeChart.configs).toHaveLength(1)
    })
    expect(fake.FakeChart.configs[0].options?.animation).toBe(false)
  })

  it('sets animation: false on Chart under prefers-reduced-motion: reduce', async () => {
    stubReducedMotion(true)
    mount(() => <Chart type="line" data={DATA} options={{ animation: { duration: 600 } }} />)
    await vi.waitFor(() => {
      expect(fake.FakeChart.configs).toHaveLength(1)
    })
    expect(fake.FakeChart.configs[0].options?.animation).toBe(false)
  })

  it('keeps ChartWrapper default animation when reduced motion is off', async () => {
    stubReducedMotion(false)
    mount(() => <ChartWrapper type="line" data={DATA} />)
    await vi.waitFor(() => {
      expect(fake.FakeChart.configs).toHaveLength(1)
    })
    expect(fake.FakeChart.configs[0].options?.animation).toEqual({
      duration: 750,
      easing: 'easeInOutQuad',
    })
  })
})
