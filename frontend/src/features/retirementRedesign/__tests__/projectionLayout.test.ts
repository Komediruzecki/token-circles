/**
 * The Retirement projection's labels never cover each other, the end marker or a crossing dot,
 * in the cases that used to pile them up: a line that ends below zero (its end value, "+3%" and
 * "-3%" all wanted the same spot), a line that ends on a target line, close targets, short and
 * long horizons, and each display toggle on and off, at phone, tablet and desktop widths.
 */
import { describe, expect, it } from 'vitest'
import { overlappingPairs } from '../../../components/charts/labelLayout'
import { crossingText, layoutProjection, targetText } from '../projectionLayout'
import { compactMoney, projectionSentence } from '../retirementMath'
import type { Rect } from '../../../components/charts/labelLayout'
import type { LifestyleLine, ProjectionLayout, ProjectionLayoutInput } from '../projectionLayout'
import type { ChartPoint } from '../retirementMath'

const money = (n: number) => compactMoney(n, 'EUR')

/** A yearly series from `f(t)` with t from 0 to 1, and a band that widens with time. */
function series(years: number, f: (t: number) => number, spread = 0.35): ChartPoint[] {
  return Array.from({ length: years + 1 }, (_, i) => {
    const t = i / years
    const val = Math.round(f(t))
    const width = Math.abs(val) * spread * t + 40_000 * t
    return {
      year: 2026 + i,
      xYr: 2026 + i,
      month: `${2026 + i}-12`,
      age: 36 + i,
      val,
      hi: Math.round(val + width),
      lo: Math.round(val - width),
      paid: 0,
    }
  })
}

function life(id: string, label: string, target: number, crossYr: number | null): LifestyleLine {
  return {
    id,
    label,
    target,
    targetToday: target,
    crossing:
      crossYr === null
        ? null
        : { xYr: crossYr, age: 36 + (crossYr - 2026), monthLabel: `Mar ${crossYr}` },
  }
}

const SIZES: Array<[number, number, boolean]> = [
  [310, 264, true],
  [344, 292, true],
  [502, 477, false],
  [672, 451, false],
  [672, 262, false],
  [900, 420, false],
]

/** Every box the chart draws text or a marker in, as the page draws them. */
function boxes(g: ProjectionLayout): Array<Rect & { id: string }> {
  const out: Array<Rect & { id: string }> = []
  if (g.end?.label) out.push({ ...g.end.label, id: 'end' })
  if (g.hiLabel) out.push({ ...g.hiLabel, id: 'hi' })
  if (g.loLabel) out.push({ ...g.loLabel, id: 'lo' })
  for (const t of g.targets) if (t.label) out.push({ ...t.label, id: `target:${t.id}` })
  for (const c of g.crossings) if (c.tag) out.push({ ...c.tag, id: `tag:${c.id}` })
  return out
}

function markers(g: ProjectionLayout): Array<Rect & { id: string }> {
  const dot = (id: string, x: number, y: number) => ({ id, x: x - 4.5, y: y - 4.5, w: 9, h: 9 })
  const out = g.crossings.map((c) => dot(`dot:${c.id}`, c.cx, c.cy))
  if (g.end) out.push(dot('enddot', g.end.x, g.end.y))
  return out
}

function expectClean(g: ProjectionLayout, input: ProjectionLayoutInput) {
  const labels = boxes(g)
  expect(overlappingPairs(labels), 'labels overlap').toEqual([])
  for (const l of labels) {
    for (const m of markers(g)) {
      const hit = l.x < m.x + m.w && m.x < l.x + l.w && l.y < m.y + m.h && m.y < l.y + l.h
      expect(hit, `${l.id} covers ${m.id}`).toBe(false)
    }
    expect(l.x).toBeGreaterThanOrEqual(0)
    expect(l.y).toBeGreaterThanOrEqual(0)
    expect(l.x + l.w).toBeLessThanOrEqual(g.W)
    expect(l.y + l.h).toBeLessThanOrEqual(g.H - g.pad.bottom)
  }
  // Nothing goes missing: every drawn target line is named on the chart or in the legend.
  for (const t of g.targets) {
    const named = t.label !== null || g.legend.some((e) => e.id === `target:${t.id}`)
    expect(named, `${t.id} is named`).toBe(true)
  }
  for (const c of g.crossings) {
    const named = c.tag !== null || g.legend.some((e) => e.id === `crossing:${c.id}`)
    expect(named, `${c.id} crossing is named`).toBe(true)
  }
  if (input.showBand) {
    const bandNamed = (g.hiLabel && g.loLabel) || g.legend.some((e) => e.kind === 'band')
    expect(Boolean(bandNamed), 'band is named').toBe(true)
  }
}

function run(
  points: ChartPoint[],
  lifestyles: LifestyleLine[],
  name: string,
  toggles: Array<Partial<ProjectionLayoutInput>> = allToggles()
) {
  for (const [width, height, narrow] of SIZES) {
    for (const t of toggles) {
      const input: ProjectionLayoutInput = {
        width,
        height,
        narrow,
        points,
        lifestyles,
        showBand: true,
        showMarkers: true,
        nominal: false,
        startYr: 2026,
        currency: 'EUR',
        money,
        ...t,
      }
      it(`${name} at ${width}x${height}, band ${input.showBand}, milestones ${input.showMarkers}, nominal ${input.nominal}`, () => {
        expectClean(layoutProjection(input), input)
      })
    }
  }
}

function allToggles(): Array<Partial<ProjectionLayoutInput>> {
  const out: Array<Partial<ProjectionLayoutInput>> = []
  for (const showBand of [true, false])
    for (const showMarkers of [true, false])
      for (const nominal of [false, true]) out.push({ showBand, showMarkers, nominal })
  return out
}

describe('a line that ends below zero (the example mid profile)', () => {
  // Rises to 200k, then is drawn down to -1.57M by 2086.
  const pts = series(60, (t) => (t < 0.2 ? 1_000_000 * t : 200_000 - 1_770_000 * ((t - 0.2) / 0.8)))
  run(pts, [life('current', 'Current lifestyle', 2_867_769, null)], 'below zero')

  it('used to stack +3%, -3% and the end value in one spot; now each has its own row', () => {
    const g = layoutProjection({
      width: 672,
      height: 451,
      narrow: false,
      points: pts,
      lifestyles: [life('current', 'Current lifestyle', 2_867_769, null)],
      showBand: true,
      showMarkers: true,
      nominal: false,
      startYr: 2026,
      currency: 'EUR',
      money,
    })
    expect(g.end?.label).not.toBeNull()
    expect(g.hiLabel).not.toBeNull()
    expect(g.loLabel).not.toBeNull()
    expect(overlappingPairs(boxes(g))).toEqual([])
  })
})

describe('a line that ends on a target line', () => {
  const pts = series(30, (t) => 1_500_000 * t, 0.1)
  run(
    pts,
    [life('a', 'Comfortable', 1_500_000, 2056), life('b', 'Current lifestyle', 900_000, 2044)],
    'end on target'
  )
})

describe('several lifestyles with close targets', () => {
  const pts = series(40, (t) => 3_000_000 * t * t)
  const close = [
    life('a', 'Lean', 1_000_000, 2050),
    life('b', 'Current lifestyle', 1_040_000, 2051),
    life('c', 'Comfortable', 1_080_000, 2051),
    life('d', 'Travel every winter', 1_120_000, 2052),
    life('e', 'A fifth one with a very long name indeed', 1_160_000, 2052),
  ]
  run(pts, close, 'five close targets')
})

describe('horizons', () => {
  run(
    series(3, (t) => 100_000 + 50_000 * t, 0.05),
    [life('a', 'Current lifestyle', 600_000, null)],
    'three-year horizon'
  )
  run(
    series(75, (t) => 4_000_000 * t),
    [life('a', 'Current lifestyle', 1_200_000, 2050), life('b', 'Comfortable', 2_000_000, 2066)],
    'seventy-five-year horizon'
  )
})

describe('label text', () => {
  const l = life('a', 'Current lifestyle', 2_867_769, null)
  it('names the lifestyle and its target in full when there is room', () => {
    expect(targetText(l, money, 400)).toBe('Current lifestyle · €2.87M')
  })
  it('cuts the name only as far as the room needs, never the amount', () => {
    const t = targetText(l, money, 150)
    expect(t.endsWith(' · €2.87M')).toBe(true)
    expect(t).toContain('…')
    expect(t.length).toBeGreaterThan(' · €2.87M'.length + 4)
  })
  it('tags a crossing with the age, or the month without a birth date', () => {
    expect(crossingText(life('a', 'Current lifestyle', 1, 2050), true)).toBe('Age 60')
    expect(crossingText(life('a', 'Lean', 1, 2050), false)).toBe('Age 60 · Lean')
    const noAge = {
      ...life('a', 'Lean', 1, 2050),
      crossing: { xYr: 2050, age: null, monthLabel: 'Mar 2050' },
    }
    expect(crossingText(noAge, true)).toBe('Mar 2050')
    expect(crossingText(noAge, false)).toBe('Mar 2050 · Lean')
  })
})

describe('colours', () => {
  it('gives each lifestyle its own colour slot, cycling after four', () => {
    const pts = series(40, (t) => 5_000_000 * t)
    const lines = [1, 2, 3, 4, 5].map((n) => life(`l${n}`, `L${n}`, n * 700_000, null))
    const g = layoutProjection({
      width: 900,
      height: 420,
      narrow: false,
      points: pts,
      lifestyles: lines,
      showBand: false,
      showMarkers: true,
      nominal: false,
      startYr: 2026,
      currency: 'EUR',
      money,
    })
    expect(g.targets.map((t) => t.colour)).toEqual([1, 2, 3, 4, 1])
  })
})

describe('the sentence above the chart', () => {
  const when = (m: string) => `M${m}`
  const reached = (label: string, month: string, age: number | null) => ({
    label,
    crossing: { month, index: 0, age, netWorth: 0, targetNominal: 0 },
  })
  it('says when each lifestyle is reached, now that the lines carry the targets', () => {
    expect(
      projectionSentence(
        [reached('Current lifestyle', '2041-03', 52.4), reached('Comfortable', '2049-06', null)],
        2086,
        when
      )
    ).toBe(
      'Your net worth reaches the target for Current lifestyle in M2041-03 (age 52) and Comfortable in M2049-06.'
    )
  })
  it('names what stays out of reach, and through when', () => {
    expect(projectionSentence([{ label: 'Current lifestyle', crossing: null }], 2086, when)).toBe(
      'Current lifestyle stays out of reach through 2086.'
    )
    expect(
      projectionSentence(
        [
          reached('Lean', '2040-01', 50),
          { label: 'Comfortable', crossing: null },
          { label: 'Travel', crossing: null },
        ],
        2086,
        when
      )
    ).toBe(
      'Your net worth reaches the target for Lean in M2040-01 (age 50). Comfortable and Travel stay out of reach through 2086.'
    )
  })
})
