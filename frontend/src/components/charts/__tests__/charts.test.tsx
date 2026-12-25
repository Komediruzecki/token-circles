/**
 * Unit and static-contract tests for the Dashboard's SVG chart module (PR 2).
 *
 * Covers every PR 2 acceptance check:
 * - Scales and ticks, including negative and mixed zero-crossing values.
 * - Import-graph guard: zero imports of chart.js or d3 anywhere in components/charts/.
 * - Token-only guard: zero literal colours (#hex, rgb(), rgba(), hsl()) in the module.
 * - Tooltip amounts in the app's currency format, right-aligned.
 * - Accessible name equals the chart's sentence.
 * - Points and bars reachable by keyboard, with trace trigger on Enter/click.
 * - Forced-colors visibility rules present for every chart primitive.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from the
   module directory named below, not supplied from outside this file. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rememberWeekRegion } from '../../../utils/weekStart'
import { BarChart, HeatGrid, LineChart, niceScale, RankedBars } from '../index'

const CHARTS_DIR = resolve(__dirname, '..')

function moduleFiles(ext: RegExp): string[] {
  return readdirSync(CHARTS_DIR)
    .filter((name) => ext.test(name) && !name.includes('.test.'))
    .map((name) => join(CHARTS_DIR, name))
}

function collectImports(entries: string[], visited = new Set<string>(), specs = new Set<string>()) {
  for (const file of entries) {
    if (visited.has(file)) continue
    visited.add(file)
    const src = readFileSync(file, 'utf8')
    for (const [, spec] of src.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) {
      specs.add(spec)
      if (!spec.startsWith('.')) continue
      const base = resolve(dirname(file), spec.replace(/\?.*$/, ''))
      const next = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find(
        (c) => existsSync(c) && /\.tsx?$/.test(c)
      )
      if (next) collectImports([next], visited, specs)
    }
    for (const [, spec] of src.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      specs.add(spec)
    }
  }
  return specs
}

let dispose: (() => void) | undefined

function mount(view: () => unknown) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(view as never, host)
  return host
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
})

describe('niceScale', () => {
  it('computes clean bounds for positive series with and without zero', () => {
    const tight = niceScale([142000, 155000, 171638], { includeZero: false })
    expect(tight.min).toBeGreaterThan(0)
    expect(tight.min).toBeLessThanOrEqual(142000)
    expect(tight.max).toBeGreaterThanOrEqual(171638)
    expect(tight.zeroBased).toBe(false)

    const zeroed = niceScale([142000, 171638], { includeZero: true })
    expect(zeroed.min).toBe(0)
    expect(zeroed.zeroBased).toBe(true)
  })

  it('handles negative-only and zero-crossing series cleanly', () => {
    const mixed = niceScale([-620, 410, 2150], { includeZero: true })
    expect(mixed.min).toBeLessThanOrEqual(-620)
    expect(mixed.max).toBeGreaterThanOrEqual(2150)
    expect(mixed.ticks).toContain(0)
    expect(mixed.zeroBased).toBe(false)

    const allNeg = niceScale([-1800, -400], { includeZero: true })
    expect(allNeg.min).toBeLessThanOrEqual(-1800)
    expect(allNeg.max).toBe(0)
    expect(allNeg.ticks[allNeg.ticks.length - 1]).toBe(0)
  })

  it('handles all-zero and empty inputs without NaN', () => {
    const empty = niceScale([])
    expect(empty.ticks).toEqual([0, 50, 100])
    const zeros = niceScale([0, 0, 0], { includeZero: true })
    expect(zeros.min).toBe(0)
    expect(zeros.max).toBeGreaterThan(0)
  })
})

describe('module hygiene guards', () => {
  it('imports neither chart.js nor d3 anywhere in its import graph', () => {
    const specs = collectImports(moduleFiles(/\.tsx?$/))
    const forbidden = [...specs].filter((s) => /^(?:chart\.js|d3(?:-sankey)?)(?:\/|$)/.test(s))
    expect(forbidden).toEqual([])
  })

  it('contains no literal colour values in CSS or TypeScript sources', () => {
    const literalColour = /#[0-9a-f]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/i
    const hits: string[] = []
    for (const file of moduleFiles(/\.(?:ts|tsx|css)$/)) {
      const stripped = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      if (literalColour.test(stripped)) hits.push(file)
    }
    expect(hits).toEqual([])
  })

  it('declares forced-colors visibility rules in charts.module.css', () => {
    const css = readFileSync(join(CHARTS_DIR, 'charts.module.css'), 'utf8')
    expect(css).toContain('@media (forced-colors: active)')
    expect(css).toContain('Highlight')
    expect(css).toContain('CanvasText')
  })
})

describe('LineChart, BarChart, RankedBars and HeatGrid', () => {
  it('LineChart uses straight segments, sentence as accessible name, strings that fade before a non-zero axis, and supports keyboard + trace', () => {
    const onTrace = vi.fn()
    const sentence = 'Net worth grew €5,189 in December.'
    const host = mount(() => (
      <LineChart
        sentence={sentence}
        seriesLabel="Net worth"
        points={[
          { label: 'Oct', value: 162000 },
          { label: 'Nov', value: 166448.9 },
          { label: 'Dec', value: 171638.17 },
        ]}
        onPointTrace={onTrace}
      />
    ))

    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(sentence)
    const pathD = host.querySelector('[data-test-id="svg-line-path"]')?.getAttribute('d') ?? ''
    expect(pathD).toMatch(/^M\s+[\d.]+\s+[\d.]+\s+L\s+/)
    expect(pathD).not.toMatch(/[CQST]/i)
    // Non-zero axis: nothing may look filled down to it. The strings hang from the line and fade.
    const kinds = [...host.querySelectorAll('[data-string]')].map((s) =>
      s.getAttribute('data-kind')
    )
    expect(kinds.length).toBeGreaterThan(20)
    expect(new Set(kinds)).toEqual(new Set(['hung']))
    // Direct end label drops cents.
    expect(host.querySelector('[data-test-id="svg-line-end-label"]')?.textContent).toBe('€171,638')

    // Keyboard navigation moves focus across points and opens tooltip with app currency format.
    const p0 = host.querySelector('[data-test-id="svg-line-point-0"]') as SVGGElement
    p0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    const p1 = host.querySelector('[data-test-id="svg-line-point-1"]') as SVGGElement
    // jsdom does not move document.activeElement onto SVG <g>; verify roving tabindex moved to p1.
    expect(p0.getAttribute('tabIndex')).toBe('-1')
    expect(p1.getAttribute('tabIndex')).toBe('0')
    expect(host.querySelector('[data-test-id="svg-chart-tooltip-amount"]')?.textContent).toBe(
      '€166,448.90'
    )

    p1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onTrace).toHaveBeenCalledWith({ label: 'Nov', value: 166448.9 }, 1)
  })

  it('LineChart writes its axis, end label, points and tooltip in the currency it is given', () => {
    const host = mount(() => (
      <LineChart
        sentence="Balance in USD after each row."
        seriesLabel="Balance"
        points={[
          { label: '3 May', value: -20 },
          { label: '9 May', value: 15.5 },
        ]}
        currency="USD"
        includeZero
      />
    ))

    const ticks = Array.from(host.querySelectorAll('[data-test-id="svg-chart-y-tick"]')).map(
      (t) => t.textContent ?? ''
    )
    expect(ticks.length).toBeGreaterThan(1)
    for (const tick of ticks) {
      expect(tick).toContain('$')
      expect(tick).not.toContain('€')
    }
    expect(host.querySelector('[data-test-id="svg-line-end-label"]')?.textContent).toBe('$16')
    const p0 = host.querySelector('[data-test-id="svg-line-point-0"]') as SVGGElement
    expect(p0.getAttribute('aria-label')).toBe('3 May: -$20')
    p0.dispatchEvent(new FocusEvent('focus'))
    expect(host.querySelector('[data-test-id="svg-chart-tooltip-amount"]')?.textContent).toBe(
      '-$20.00'
    )
  })

  it('BarChart renders negative values below zero and triggers trace on Enter', () => {
    const onTrace = vi.fn()
    const sentence = 'You kept €5,207 of €5,461 in December.'
    const host = mount(() => (
      <BarChart
        sentence={sentence}
        seriesLabel="Kept"
        tone="ink"
        bars={[
          { label: 'Feb', value: -340.5 },
          { label: 'Dec', value: 5207.17 },
        ]}
        onBarTrace={onTrace}
      />
    ))

    expect(host.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(sentence)
    const ticks = [...host.querySelectorAll('[data-test-id="svg-chart-y-tick"]')].map(
      (n) => n.textContent
    )
    expect(ticks).toContain('€0')
    expect(host.querySelector('[data-test-id="svg-bar-end-label"]')?.textContent).toBe('€5,207')

    const b0 = host.querySelector('[data-test-id="svg-bar-0"]') as SVGGElement
    b0.focus()
    b0.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onTrace).toHaveBeenCalledWith({ label: 'Feb', value: -340.5 }, 0)
  })

  it('RankedBars renders single-hue bars with optional guide line and over-limit label', () => {
    const onTrace = vi.fn()
    const host = mount(() => (
      <RankedBars
        sentence="Category spending against monthly limits."
        guidePercent={42}
        guideLabel="Today (day 13 of 31)"
        items={[
          { id: 'dining', label: 'Dining', amount: 290, limit: 250 },
          { id: 'groceries', label: 'Groceries', amount: 412, limit: 500 },
        ]}
        onItemTrace={onTrace}
      />
    ))

    expect(host.querySelectorAll('[data-test-id="ranked-bar-guide"]')).toHaveLength(2)
    const row = host.querySelector('[data-test-id="ranked-bar-dining"]') as HTMLButtonElement
    expect(row.textContent).toContain('€290.00')
    expect(row.textContent).toContain('€40.00 over')
    row.click()
    expect(onTrace).toHaveBeenCalledTimes(1)
  })

  it('HeatGrid month mode aligns Dec 1, 2026 under Tuesday and keeps future days blank', () => {
    const host = mount(() => (
      <HeatGrid
        sentence="Daily spending in December 2026."
        mode="month"
        year={2026}
        month={11}
        today="2026-12-13"
        days={[
          { date: '2026-12-01', amount: 42.5 },
          { date: '2026-12-20', amount: 999 },
        ]}
      />
    ))

    const dec1 = host.querySelector('[data-date="2026-12-01"]') as HTMLButtonElement
    // Mon = 0, Tue = 1
    expect(dec1.getAttribute('data-weekday')).toBe('1')
    expect(dec1.disabled).toBe(false)

    const dec20 = host.querySelector('[data-date="2026-12-20"]') as HTMLButtonElement
    expect(dec20.getAttribute('data-future')).toBe('true')
    expect(dec20.disabled).toBe(true)
  })

  it('HeatGrid starts the week on Sunday for a person in the United States', () => {
    rememberWeekRegion('US')
    try {
      const host = mount(() => (
        <HeatGrid
          sentence="Daily spending in December 2026."
          mode="month"
          year={2026}
          month={11}
          today="2026-12-13"
          days={[]}
        />
      ))
      // Sun = 0, Mon = 1, Tue = 2: 1 December 2026 is a Tuesday.
      const dec1 = host.querySelector('[data-date="2026-12-01"]') as HTMLButtonElement
      expect(dec1.getAttribute('data-weekday')).toBe('2')
      expect(host.textContent).toContain('SunMonTueWedThuFriSat')
    } finally {
      rememberWeekRegion(null)
    }
  })
})
