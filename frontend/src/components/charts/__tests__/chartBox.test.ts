/**
 * How tall a chart draws in its card: at least a readable floor, at most a sensible ceiling, and
 * otherwise exactly the height the card leaves. The CSS floor in charts.module.css must match the
 * numbers here, or the box and the drawing would disagree before the first measurement.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- reads this module's own stylesheet. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fitChartHeight, fitFor, NARROW_BELOW, NARROW_FIT, WIDE_FIT } from '../chartBox'

describe('fitChartHeight', () => {
  it('fills the height a tall card leaves (tablet landscape beside a long form)', () => {
    expect(fitChartHeight(672, 451)).toBe(451)
  })

  it('never draws a wide chart flatter than the old 680 x 264 drawing', () => {
    expect(fitChartHeight(680, 100)).toBe(Math.round(680 * WIDE_FIT.minRatio))
  })

  it('stops growing at the ceiling, so a very tall card does not stretch the plot', () => {
    expect(fitChartHeight(680, 2000)).toBe(WIDE_FIT.maxPx)
    expect(fitChartHeight(400, 2000)).toBe(Math.round(400 * NARROW_FIT.maxRatio))
  })

  it('keeps a phone chart readable: at least 220 px, and taller than wide cards in ratio', () => {
    expect(fitChartHeight(310, 0)).toBe(Math.max(220, Math.round(310 * NARROW_FIT.minRatio)))
    expect(fitChartHeight(250, 50)).toBe(220)
    expect(NARROW_FIT.minRatio).toBeGreaterThan(WIDE_FIT.minRatio)
  })

  it('uses the floor before the box has been measured', () => {
    expect(fitChartHeight(680, Number.NaN)).toBe(fitChartHeight(680, 0))
  })

  it('switches to the narrow fit below the narrow width', () => {
    expect(fitFor(NARROW_BELOW - 1)).toBe(NARROW_FIT)
    expect(fitFor(NARROW_BELOW)).toBe(WIDE_FIT)
  })

  it('is stable: feeding its answer back in gives the same answer (no resize loop)', () => {
    for (const w of [300, 344, 459, 460, 502, 672, 900]) {
      for (const avail of [0, 150, 236, 400, 451, 800]) {
        const once = fitChartHeight(w, avail)
        expect(fitChartHeight(w, once)).toBe(once)
      }
    }
  })
})

describe('the CSS floor matches the fits', () => {
  const css = readFileSync(resolve(__dirname, '../charts.module.css'), 'utf8')
  it('wide boxes', () => {
    expect(css).toContain(
      `padding-top: max(${WIDE_FIT.minPx}px, ${Math.round(WIDE_FIT.minRatio * 100)}%)`
    )
  })
  it('narrow boxes, below the narrow width', () => {
    expect(css).toContain(`@container (max-width: ${NARROW_BELOW - 1}px)`)
    expect(css).toContain(
      `padding-top: max(${NARROW_FIT.minPx}px, ${Math.round(NARROW_FIT.minRatio * 100)}%)`
    )
  })
  it('positions the drawing absolutely, so it cannot make its box taller', () => {
    expect(css).toMatch(/\.boxFrame \{\s*position: absolute;/)
  })
})
