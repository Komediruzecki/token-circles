/**
 * The Retirement page's figures, checked against values worked out by hand.
 *
 * Most fixtures use a 0% return with inflation off, so net worth after m months is exactly
 * opening + m x contribution and every expected number below can be checked on paper. Birth month
 * 1990-01 with "plan until 40" from a 2026-12 start gives a 37-month horizon: rows 0..37, chart
 * points at months 0, 12, 24, 36 plus the last month, 37.
 *
 * All amounts are invented.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from '../../../../../shared/retirementSettings'
import { formatCurrency } from '../../../core/api'
import {
  buildChartPoints,
  buildProjectionBundle,
  compactMoney,
  contributionSliderMax,
  currencySymbol,
  curveValAt,
  formatMoney,
  goalProgressPct,
  goalsAllocatedTotal,
  horizonYears,
  milestoneValue,
  niceStep,
  projectionScale,
  shortLabel,
  summaryStats,
  tickMoney,
  tooltipEntries,
  wholeMoney,
  yPosition,
} from '../retirementMath'
import type { RetirementSettings } from '../../../../../shared/retirementSettings'

const START = '2026-12'

/** 0% return, no inflation, 37 months: net worth = opening + months x contribution. */
function linearPlan(netWorth: number, monthlyContribution: number): RetirementSettings {
  return {
    ...DEFAULT_SETTINGS,
    netWorth,
    monthlyContribution,
    annualReturnPct: 0,
    adjustForInflation: false,
    birthMonth: '1990-01',
    lifeExpectancyAge: 40,
  }
}

function pointsFor(settings: RetirementSettings, opts: { band?: boolean; nominal?: boolean } = {}) {
  const bundle = buildProjectionBundle(settings, START, opts.band ?? false)
  return { bundle, points: buildChartPoints(bundle, opts.nominal ?? true, START) }
}

function scaleFor(
  settings: RetirementSettings,
  opts: { band?: boolean; markers?: boolean; phone?: boolean } = {}
) {
  const { bundle, points } = pointsFor(settings, { band: opts.band })
  return projectionScale({
    points,
    lifestyles: bundle.base.lifestyles.slice(0, 2),
    nominal: true,
    showBand: opts.band ?? false,
    showMarkers: opts.markers ?? false,
    phone: opts.phone ?? false,
  })
}

describe('money labels', () => {
  it('writes the same text as core/api formatCurrency, so the copy cannot drift', () => {
    for (const currency of ['EUR', 'USD', 'GBP', 'JPY', 'CHF']) {
      for (const amount of [0, -0, 0.004, -0.004, 12, 1234.5, -12000, 50_000_000]) {
        expect(formatMoney(amount, currency)).toBe(formatCurrency(amount, currency))
      }
    }
  })

  it('formats whole amounts in the local currency, sign first for a negative', () => {
    expect(wholeMoney(12000, 'EUR')).toBe('€12,000')
    expect(wholeMoney(-12000, 'EUR')).toBe('-€12,000')
    expect(wholeMoney(1234.5, 'EUR')).toBe('€1,235')
    expect(wholeMoney(-0.4, 'EUR')).toBe('€0')
    expect(wholeMoney(50_000_000, 'EUR')).toBe('€50,000,000')
  })

  it('uses only the one local currency it is given: no conversion, just its sign', () => {
    expect(wholeMoney(12000, 'USD')).toBe('$12,000')
    expect(wholeMoney(12000, 'GBP')).toBe('£12,000')
    expect(wholeMoney(12000, 'JPY')).toBe('¥12,000')
    expect(wholeMoney(12000, 'CHF')).toMatch(/^CHF\s12,000$/)
    expect(currencySymbol('EUR')).toBe('€')
    expect(currencySymbol('CHF')).toBe('CHF')
    expect(tickMoney(200_000, 'CHF')).toBe('CHF200k')
    expect(compactMoney(-23_000, 'USD')).toBe('-$23k')
  })

  it('shortens chart labels', () => {
    expect(compactMoney(950, 'EUR')).toBe('€950')
    expect(compactMoney(12_400, 'EUR')).toBe('€12k')
    expect(compactMoney(-23_000, 'EUR')).toBe('-€23k')
    expect(compactMoney(1_250_000, 'EUR')).toBe('€1.25M')
    expect(compactMoney(50_000_000, 'EUR')).toBe('€50.00M')
    expect(tickMoney(0, 'EUR')).toBe('€0')
    expect(tickMoney(200_000, 'EUR')).toBe('€200k')
    expect(tickMoney(1_500_000, 'EUR')).toBe('€1.5M')
    expect(tickMoney(13_000_000, 'EUR')).toBe('€13.0M')
  })

  it('puts the sign before the currency on negative axis ticks', () => {
    expect(tickMoney(-50_000, 'EUR')).toBe('-€50k')
    expect(tickMoney(-200_000, 'EUR')).toBe('-€200k')
    expect(tickMoney(-1_500_000, 'EUR')).toBe('-€1.5M')
  })
})

describe('empty profile (no accounts, nothing saved)', () => {
  const settings = normalizeSettings({})

  it('projects the defaults: 0 opening, 500 a month, 60 years', () => {
    const { bundle, points } = pointsFor(settings)
    expect(bundle.base.rows).toHaveLength(721)
    expect(bundle.high).toBeNull()
    expect(bundle.low).toBeNull()
    expect(points).toHaveLength(61)
    expect(points[0]).toEqual({
      year: 2026,
      xYr: 2026,
      month: '2026-12',
      age: null,
      val: 0,
      hi: 0,
      lo: 0,
      paid: 0,
    })
    // 720 months x 500 paid in, nothing at the start.
    expect(points[60]!.paid).toBe(360_000)
    expect(points[60]!.year).toBe(2086)
    expect(horizonYears(bundle.base.rows.length)).toBe(60)
  })

  it('reads the readout strip without NaN or Infinity', () => {
    const { bundle } = pointsFor(settings)
    const stats = summaryStats(bundle.base, true, settings.safeWithdrawalRatePct)
    expect(stats.paidIn).toBe(360_000)
    for (const v of Object.values(stats)) expect(Number.isFinite(v)).toBe(true)
    expect(goalsAllocatedTotal([])).toBe(0)
  })

  it('keeps the positive-only scale: 0 floor, 200k minimum, five grid lines', () => {
    const { points } = pointsFor(settings)
    expect(points.every((p) => p.val >= 0)).toBe(true)
    const scale = scaleFor(settings, { markers: false })
    expect(scale.yMin).toBe(0)
    expect(scale.gridVals[0]).toBe(0)
    expect(scale.gridVals).toHaveLength(5)
  })
})

describe('linear plan: 10,000 opening, 1,000 a month, 0% return', () => {
  const settings = linearPlan(10_000, 1000)

  it('samples one point a year plus the last month', () => {
    const { bundle, points } = pointsFor(settings)
    expect(bundle.base.rows).toHaveLength(38)
    expect(points.map((p) => p.val)).toEqual([10_000, 22_000, 34_000, 46_000, 47_000])
    expect(points.map((p) => p.paid)).toEqual([10_000, 22_000, 34_000, 46_000, 47_000])
    expect(points.map((p) => p.year)).toEqual([2026, 2027, 2028, 2029, 2030])
    expect(points.map((p) => p.age)).toEqual([36, 37, 38, 39, 40])
    expect(points[4]!.xYr).toBeCloseTo(2026 + 37 / 12, 10)
    expect(points[4]!.month).toBe('2030-01')
    // Band off: hi and lo repeat the line.
    expect(points.every((p) => p.hi === p.val && p.lo === p.val)).toBe(true)
  })

  it('reads the readout strip', () => {
    const { bundle } = pointsFor(settings)
    const stats = summaryStats(bundle.base, true, 4)
    expect(stats.finalNw).toBe(47_000)
    expect(stats.paidIn).toBe(47_000)
    expect(stats.growth).toBe(0)
    expect(stats.realReturnPct).toBe(0)
    // 47,000 x 4% / 12
    expect(stats.monthlyDraw).toBeCloseTo(156.6667, 4)
    expect(stats.swr).toBe(4)
    expect(horizonYears(bundle.base.rows.length)).toBe(3)
  })

  it('interpolates the line between yearly points', () => {
    const { points } = pointsFor(settings)
    expect(curveValAt(points, 2026.5, -1)).toBe(16_000)
    expect(curveValAt(points, 2020, -1)).toBe(10_000)
    expect(curveValAt(points, 2040, -1)).toBe(47_000)
    expect(curveValAt([], 2027, -1)).toBe(-1)
  })

  it('places the default 600,000 lifestyle target', () => {
    const { bundle } = pointsFor(settings)
    const life = bundle.base.lifestyles[0]!
    expect(life.targetToday).toBe(600_000)
    expect(life.crossing).toBeNull()
    expect(milestoneValue(life, false, bundle.base)).toBe(600_000)
    // Nominal with 0% inflation: still 600,000 at the end of the horizon.
    expect(milestoneValue(life, true, bundle.base)).toBe(600_000)
  })

  it('scales to the milestone when markers are on and to 200k when off', () => {
    // max(47,000, 600,000 x 1.12, 200,000) = 672,000; / 4 = 168,000 -> step 200,000.
    expect(scaleFor(settings, { markers: true })).toEqual({
      yMin: 0,
      yMax: 800_000,
      step: 200_000,
      gridVals: [0, 200_000, 400_000, 600_000, 800_000],
    })
    expect(scaleFor(settings, { markers: true, phone: true }).gridVals).toEqual([
      0, 400_000, 800_000,
    ])
    expect(scaleFor(settings, { markers: false })).toEqual({
      yMin: 0,
      yMax: 200_000,
      step: 50_000,
      gridVals: [0, 50_000, 100_000, 150_000, 200_000],
    })
  })

  it('maps values onto the plot with 0 at the bottom', () => {
    const scale = { yMin: 0, yMax: 200_000 }
    expect(yPosition(0, scale, 0, 200)).toBe(200)
    expect(yPosition(200_000, scale, 0, 200)).toBe(0)
    expect(yPosition(50_000, scale, 0, 200)).toBe(150)
  })

  it('lists the tooltip rows', () => {
    const { points } = pointsFor(settings)
    expect(tooltipEntries(points[1]!, false, 'EUR')).toEqual([
      { label: 'Projected', value: '€22,000' },
      { label: 'Paid in', value: '€22,000' },
    ])
    expect(tooltipEntries(points[1]!, true, 'EUR').map((e) => e.label)).toEqual([
      'Projected',
      'Paid in',
      '+3% return',
      '-3% return',
    ])
  })
})

describe('one row (the plan ends this month)', () => {
  // Born 1900, plan until 40: the horizon is already over, so only the opening row remains.
  const settings: RetirementSettings = {
    ...linearPlan(25_000, 1000),
    birthMonth: '1900-01',
  }

  it('draws a single point and finite figures', () => {
    const { bundle, points } = pointsFor(settings, { band: true })
    expect(bundle.base.rows).toHaveLength(1)
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ val: 25_000, hi: 25_000, lo: 25_000, paid: 25_000 })
    expect(horizonYears(1)).toBe(1)
    const stats = summaryStats(bundle.base, true, 4)
    expect(stats).toMatchObject({ finalNw: 25_000, paidIn: 25_000, growth: 0 })
    const scale = scaleFor(settings, { band: true, markers: true })
    expect(Number.isFinite(yPosition(points[0]!.val, scale, 26, 230))).toBe(true)
    expect(curveValAt(points, 2030, 0)).toBe(25_000)
  })
})

describe('negative net worth (debt larger than assets)', () => {
  // -60,000 opening, 1,000 a month: still -23,000 at the end.
  const deep = linearPlan(-60_000, 1000)
  // -12,000 opening, 1,000 a month: crosses zero at month 12.
  const crossing = linearPlan(-12_000, 1000)

  it('keeps the values below zero instead of flattening them to 0', () => {
    const { points } = pointsFor(deep)
    expect(points.map((p) => p.val)).toEqual([-60_000, -48_000, -36_000, -24_000, -23_000])
    expect(points.map((p) => p.paid)).toEqual([-60_000, -48_000, -36_000, -24_000, -23_000])
  })

  it('keeps the range band below zero too', () => {
    const { points } = pointsFor(deep, { band: true })
    // Month 0 has had no return applied, so all three lines start at the opening debt.
    expect(points[0]).toMatchObject({ val: -60_000, hi: -60_000, lo: -60_000 })
    expect(points.every((p) => p.hi < 0 && p.lo < 0)).toBe(true)
  })

  it('extends the y axis below zero, with 0 on a grid line', () => {
    // Lowest -60,000, highest 0: span 60,000 / 4 = 15,000 -> step 50,000.
    // Two steps down (-100,000), one step up (50,000).
    expect(scaleFor(deep)).toEqual({
      yMin: -100_000,
      yMax: 50_000,
      step: 50_000,
      gridVals: [-100_000, -50_000, 0, 50_000],
    })
    // Phone: every other step from 0, plus both ends.
    expect(scaleFor(deep, { phone: true }).gridVals).toEqual([-100_000, 0, 50_000])
  })

  it('plots negative values below the zero line', () => {
    const scale = scaleFor(deep)
    // Plot 0..150: 150,000 of range, 1px per 1,000.
    expect(yPosition(0, scale, 0, 150)).toBe(50)
    expect(yPosition(-60_000, scale, 0, 150)).toBe(110)
    expect(yPosition(-100_000, scale, 0, 150)).toBe(150)
  })

  it('keeps the milestone range above zero when the line crosses it', () => {
    // Lowest -12,000, highest the 672,000 milestone: span 684,000 / 4 = 171,000 -> step 200,000.
    expect(scaleFor(crossing, { markers: true })).toEqual({
      yMin: -200_000,
      yMax: 800_000,
      step: 200_000,
      gridVals: [-200_000, 0, 200_000, 400_000, 600_000, 800_000],
    })
    expect(scaleFor(crossing, { markers: true, phone: true }).gridVals).toEqual([
      -200_000, 0, 400_000, 800_000,
    ])
  })

  it('shows the negative amount in the tooltip and end label', () => {
    const { points } = pointsFor(crossing)
    expect(points.map((p) => p.val)).toEqual([-12_000, 0, 12_000, 24_000, 25_000])
    expect(tooltipEntries(points[0]!, false, 'EUR')).toEqual([
      { label: 'Projected', value: '-€12,000' },
      { label: 'Paid in', value: '-€12,000' },
    ])
    const end = pointsFor(deep).points.at(-1)!
    expect(compactMoney(end.val, 'EUR')).toBe('-€23k')
    expect(wholeMoney(end.val, 'EUR')).toBe('-€23,000')
  })

  it('reads the readout strip without a negative runway', () => {
    const { bundle } = pointsFor(deep)
    const stats = summaryStats(bundle.base, true, 4)
    expect(stats.finalNw).toBe(-23_000)
    expect(stats.paidIn).toBe(-23_000)
    expect(stats.growth).toBe(0)
    expect(stats.monthlyDraw).toBe(0)
  })
})

describe('large amounts', () => {
  it('steps the axis in whole millions past 5M', () => {
    const settings = linearPlan(50_000_000, 0)
    const { points } = pointsFor(settings)
    expect(points.every((p) => p.val === 50_000_000)).toBe(true)
    // 50,000,000 / 4 = 12.5M -> 13M.
    expect(scaleFor(settings)).toEqual({
      yMin: 0,
      yMax: 52_000_000,
      step: 13_000_000,
      gridVals: [0, 13_000_000, 26_000_000, 39_000_000, 52_000_000],
    })
  })

  it('stays finite at the largest opening net worth the settings accept', () => {
    const settings = { ...DEFAULT_SETTINGS, netWorth: 1e12, birthMonth: '1990-01' }
    const { bundle, points } = pointsFor(settings, { band: true })
    const stats = summaryStats(bundle.base, false, 4)
    for (const v of Object.values(stats)) expect(Number.isFinite(v)).toBe(true)
    const scale = scaleFor(settings, { band: true, markers: true })
    expect(Number.isFinite(scale.yMax)).toBe(true)
    expect(points.every((p) => Number.isFinite(yPosition(p.hi, scale, 26, 230)))).toBe(true)
  })

  it('picks the next round step', () => {
    expect(niceStep(1)).toBe(50_000)
    expect(niceStep(50_001)).toBe(100_000)
    expect(niceStep(300_000)).toBe(400_000)
    expect(niceStep(5_000_000)).toBe(5_000_000)
    expect(niceStep(5_000_001)).toBe(6_000_000)
  })
})

describe('goals and sliders', () => {
  it('adds what is in each pot as stored, whatever currency it was entered in', () => {
    // A goal has no currency field; amounts are summed as plain numbers.
    expect(goalsAllocatedTotal([{ current_amount: 1000 }, { current_amount: 2500 }])).toBe(3500)
    expect(goalsAllocatedTotal([{ current_amount: Number.NaN }, { current_amount: 40 }])).toBe(40)
    expect(goalsAllocatedTotal([{ current_amount: -300 }, { current_amount: 1000 }])).toBe(700)
  })

  it('caps goal progress at 0 and 100 and never divides by 0', () => {
    expect(goalProgressPct(500, 1000)).toBe(50)
    expect(goalProgressPct(333, 1000)).toBe(33)
    expect(goalProgressPct(0, 0)).toBe(0)
    expect(goalProgressPct(5, 0)).toBe(100)
    expect(goalProgressPct(-10, 100)).toBe(0)
    expect(goalProgressPct(2000, 1000)).toBe(100)
  })

  it('sizes the contribution slider', () => {
    expect(contributionSliderMax(500)).toBe(5000)
    expect(contributionSliderMax(3333)).toBe(5000)
    expect(contributionSliderMax(4000)).toBe(6000)
    expect(contributionSliderMax(-200)).toBe(5000)
  })
})

describe('milestone tag names', () => {
  it('keeps a short name and cuts a long one to 24 characters', () => {
    expect(shortLabel('Comfortable')).toBe('Comfortable')
    expect(shortLabel('x'.repeat(24))).toBe('x'.repeat(24))
    const cut = shortLabel('Q'.repeat(200))
    expect(Array.from(cut)).toHaveLength(24)
    expect(cut.endsWith('\u2026')).toBe(true)
    expect(shortLabel('Travel and long stays abroad')).toBe('Travel and long stays a\u2026')
  })
})

describe('chart scale from the whole series', () => {
  const point = (i: number, val: number, hi = val, lo = val) => ({
    year: 2027 + i,
    xYr: 2027 + i,
    month: `${2027 + i}-01`,
    age: null,
    val,
    hi,
    lo,
    paid: 0,
  })
  const scale = (points: ReturnType<typeof point>[], showBand = false) =>
    projectionScale({
      points,
      lifestyles: [],
      nominal: true,
      showBand,
      showMarkers: false,
      phone: false,
    })

  it('a projection that peaks mid-horizon stays on the chart', () => {
    // Saved up to 900,000 by retirement, then drawn down to 150,000 at the end.
    const points = [point(0, 100_000), point(1, 900_000), point(2, 150_000)]
    const s = scale(points)
    expect(s.yMin).toBe(0)
    expect(s.yMax).toBeGreaterThanOrEqual(900_000)
  })

  it('with the band on, the highest +3% point sets the top', () => {
    const points = [point(0, 100_000), point(1, 800_000, 1_300_000, 500_000), point(2, 200_000)]
    expect(scale(points, true).yMax).toBeGreaterThanOrEqual(1_300_000)
  })

  it('a series that ends at its peak keeps the same scale as before', () => {
    const points = [point(0, 100_000), point(1, 300_000), point(2, 640_000)]
    // niceStep(640,000 / 4) = 200,000, so four steps reach 800,000.
    expect(scale(points)).toMatchObject({ yMin: 0, yMax: 800_000 })
  })
})
