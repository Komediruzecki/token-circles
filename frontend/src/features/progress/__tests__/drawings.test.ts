/** The geometry of Progress's drawings: the circles, the rings, the line of years. */
import { describe, expect, it } from 'vitest'
import { chainOf, madeOf, PAGER, ROW } from '../chainShape'
import { growthOf, tookThatFits } from '../growthShape'
import { yearsLine } from '../yearsShape'
import type { PathCircle } from '../../../../../shared/guidance/path'

const circles = (current: number, over: Partial<PathCircle> = {}): PathCircle[] =>
  Array.from({ length: 7 }, (_, i) => ({
    circle: (i + 1) as PathCircle['circle'],
    name: `Circle ${i + 1}`,
    state: i + 1 < current ? 'reached' : i + 1 === current ? 'current' : 'later',
    measure: i + 1 < current ? 1 : i + 1 === current ? 0.21 : null,
    months: null,
    took: i + 1 < current ? 'Ten in reach' : null,
    tookShort: i + 1 < current ? 'Ten' : null,
    at: i + 1 === current ? '€24,000' : null,
    under: i + 1 === current ? '21% of €110,000' : null,
    shared: i + 1 === current ? { share: '21%', of: '€24,000 of €110,000' } : null,
    ...(i + 1 === current ? over : {}),
  }))
const states = (current: number) => circles(current).map((c) => c.state)

describe('the seven circles', () => {
  it('each hold the ones before them, at every stage and width', () => {
    for (const width of [320, 360, 390, 430, 480]) {
      for (let current = 1; current <= 8; current++) {
        const { rings, height } = growthOf(circles(current), { size: 'phone', width })
        const edges = rings.map((ring) => ring.lines[0].r!)
        for (let i = 1; i < 7; i++) expect(edges[i]).toBeGreaterThan(edges[i - 1] + 20)
        expect(height).toBeGreaterThanOrEqual(edges[6] * 2)
        // Each circle's words are its link: a fingertip tall.
        for (const { label } of rings) expect(label.height).toBeGreaterThanOrEqual(44)
      }
    }
  })

  it('fit the circle being made on a phone while four are finished', () => {
    for (const width of [390, 430]) {
      const { rings } = growthOf(circles(5), { size: 'phone', width })
      expect(rings[4].lines[0].r! * 2).toBeLessThanOrEqual(width - 10)
    }
  })

  it('fill the circle being made as far as it has come, and never to its edge', () => {
    const lines = (over: Partial<PathCircle>, current = 5) =>
      growthOf(circles(current, over), { size: 'phone', width: 390 }).rings[current - 1].lines
        .length - 1
    expect(lines({ measure: 0 })).toBe(0)
    expect(lines({ measure: 0.5 })).toBe(12)
    expect(lines({ measure: 0.99 })).toBe(23)
    expect(lines({ measure: null })).toBe(0)
    expect(lines({ months: 7, measure: 7 / 12 }, 1)).toBe(7)
  })

  it('makes a long amount smaller, so it stays inside its circle', () => {
    const at = (text: string, current = 5) =>
      growthOf(circles(current, { at: text }), { size: 'phone', width: 320 }).rings[current - 1]
    expect(at('€24,000').figurePx).toBeNull()
    expect(at('HUF 1,100,000,000').figurePx).toBeLessThan(31)
    expect(at('HUF 1,100,000,000').figurePx).toBeGreaterThanOrEqual(19)
    expect(at('HUF 1,450,000', 2).figurePx).toBeLessThan(31)
  })

  // A phone set to larger text draws every word larger, and the circles hold the same words.
  it('grow with larger text, so each circle still holds its own words', () => {
    for (const width of [320, 390]) {
      for (let current = 1; current <= 8; current++) {
        const usual = growthOf(circles(current), { size: 'phone', width })
        const large = growthOf(circles(current), { size: 'phone', width, text: 2 })
        large.rings.forEach((ring, i) => {
          const { height, pad } = usual.rings[i].label
          expect(ring.label.height - ring.label.pad).toBeGreaterThanOrEqual((height - pad) * 2 - 6)
          expect(ring.label.width).toBeLessThanOrEqual(width)
        })
      }
    }
    // The amount is drawn at twice this size, and stays inside its circle.
    const making = (text: number) =>
      growthOf(circles(5, { at: '€2,653,875' }), { size: 'phone', width: 320, text }).rings[4]
    expect(making(1).figurePx).toBeNull()
    expect(making(2).figurePx).toBeGreaterThanOrEqual(19)
    expect(making(2).figurePx! * 2 * 0.55 * '€2,653,875'.length).toBeLessThanOrEqual(320 - 24)
  })

  it('say what a circle took as far as it fits', () => {
    const left = (amount: string) => ({
      took: `${amount} left a month`,
      tookShort: `${amount} left`,
    })
    const { rings } = growthOf(circles(5), { size: 'phone', width: 390 })
    expect(tookThatFits(left('€800'), rings[1], 'phone')).toBe('€800 left a month')
    expect(tookThatFits(left('HUF 1,250,000'), rings[0], 'phone')).toBeNull()
    expect(tookThatFits(left('HUF 250,000'), rings[1], 'phone')).toBe('HUF 250,000 left')
    expect(tookThatFits({ took: null, tookShort: null }, rings[1], 'phone')).toBeNull()
    const large = growthOf(circles(5), { size: 'phone', width: 390, text: 2 }).rings
    expect(tookThatFits(left('€800'), large[1], 'phone', 2)).toBe('€800 left a month')
    expect(tookThatFits(left('HUF 11,250,000,000'), large[3], 'phone', 2)).toBe(
      'HUF 11,250,000,000 left'
    )
  })
})

describe('the chain', () => {
  it('draws every ring, the finished ones linked, the one being made hung in the last', () => {
    const { pieces, width } = chainOf(states(5), ROW)
    expect(pieces.filter((p) => p.clip === null).map((p) => p.i)).toEqual([5, 6, 4, 0, 1, 2, 3])
    expect(pieces.filter((p) => p.clip !== null).map((p) => p.i)).toEqual([0, 1, 2, 4])
    expect(width).toBe(166)
    expect(chainOf(states(1), ROW).pieces.every((p) => p.clip === null)).toBe(true)
    expect(chainOf(states(8), ROW).pieces.filter((p) => p.clip !== null)).toHaveLength(6)
  })

  it('turns past half with the long way round', () => {
    expect(madeOf(PAGER, 4, 0.2).arcs[0]).toContain(' 0 0 1 ')
    expect(madeOf(PAGER, 4, 0.7).arcs[0]).toContain(' 0 1 1 ')
  })
})

describe('the line of years', () => {
  it('stands on zero, and runs under it in a year that lost money', () => {
    const up = yearsLine([100, 300, 200], 350, 88)
    expect(up.below).toBe(false)
    expect(up.zero).toBe(86)
    expect(up.points[1]).toEqual({ left: 50, top: 2 })
    const down = yearsLine([100, -100], 350, 88)
    expect(down.below).toBe(true)
    expect(down.zero).toBe(44)
    expect(yearsLine([-5, -10], 350, 88).zero).toBe(2)
  })

  it('has a line for one year, and for years that kept nothing', () => {
    for (const kept of [[50], [0, 0, 0]]) {
      const line = yearsLine(kept, 350, 88)
      expect(line.strokes).toHaveLength(4)
      expect(/null|NaN/.test(JSON.stringify(line))).toBe(false)
    }
  })

  it('never swings past a year', () => {
    const { strokes } = yearsLine([0, 0, 1000, 1000, 0], 400, 100)
    const ys = [...strokes[0].d.matchAll(/-?[\d.]+ (-?[\d.]+)/g)].map((m) => Number(m[1]))
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(2)
    expect(Math.max(...ys)).toBeLessThanOrEqual(98)
  })
})
