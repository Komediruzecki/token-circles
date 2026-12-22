/** The road: as many dashes as the figure above it says, on tarmac that stays inside its box. */
import { describe, expect, it } from 'vitest'
import { drawRoad, stepsPerDash } from '../road'
import type { RoadPart } from '../road'

const part = (key: string, steps: number, name = key): RoadPart => ({
  key,
  steps,
  names: [name],
  amount: `${steps} c`,
})
const PHONE = { width: 288, runs: 3, gap: 78 }
const WIDE = { width: 548, runs: 2, gap: 92 }
const CAR = [part('fuel', 12), part('insurance', 12), part('service', 4), part('value', 7)]

describe('the dashes', () => {
  it('are as many as the cents, part by part', () => {
    for (const size of [PHONE, WIDE]) {
      const road = drawRoad(CAR, size)
      expect(road.perDash).toBe(1)
      expect(road.dashes).toHaveLength(35)
      for (const { key, steps } of CAR) {
        expect(road.dashes.filter((dash) => dash.key === key)).toHaveLength(steps)
      }
    }
  })

  it('take more cents each when there would be too many to count', () => {
    expect([1, 60, 61, 120, 121, 300, 301, 6000, 6001].map(stepsPerDash)).toEqual([
      1, 1, 2, 2, 5, 5, 10, 100, 200,
    ])
    // Five cents to a dash: 152 is thirty of them and one of two cents.
    const road = drawRoad([part('fuel', 152)], PHONE)
    expect(road.perDash).toBe(5)
    expect(road.dashes).toHaveLength(31)
    const [whole, rest] = [road.dashes[0].length, road.dashes[30].length]
    expect(rest / whole).toBeCloseTo(2 / 5, 5)
  })

  it('still make the total when no part is a whole number of them', () => {
    const parts = [part('a', 33), part('b', 47), part('c', 51)]
    const road = drawRoad(parts, PHONE)
    const whole = Math.max(...road.dashes.map((dash) => dash.length))
    const made = road.dashes.reduce((sum, dash) => sum + (dash.length / whole) * road.perDash, 0)
    expect(made).toBeCloseTo(131, 5)
  })

  it('leave a part of nothing out, and a road of nothing empty', () => {
    expect(drawRoad([part('a', 3), part('b', 0)], PHONE).cuts).toHaveLength(0)
    const none = drawRoad([], PHONE)
    expect(none.dashes).toHaveLength(0)
    expect(none.path).not.toContain('NaN')
  })

  it.each([
    ['a phone', PHONE],
    ['a desktop', WIDE],
  ])('stand apart far enough to count, inside the box, on %s', (_, size) => {
    for (const total of [1, 3, 9, 15, 25, 44, 60, 61, 100, 299, 7000]) {
      const road = drawRoad([part('a', total)], size)
      for (const dash of road.dashes) {
        expect(dash.x).toBeGreaterThan(0)
        expect(dash.x).toBeLessThan(size.width)
        expect(dash.y).toBeLessThan(road.height)
      }
      const gaps = road.dashes
        .slice(1)
        .map((dash, i) => Math.hypot(dash.x - road.dashes[i].x, dash.y - road.dashes[i].y))
      // 9.5 px from one dash to the next, on the narrowest road with the most dashes on it.
      if (gaps.length > 0) expect(Math.min(...gaps), String(total)).toBeGreaterThan(9.5)
      if (gaps.length > 0) expect(Math.max(...gaps), String(total)).toBeLessThan(34)
    }
  })
})

describe('the names', () => {
  const boxes = (road: ReturnType<typeof drawRoad>) =>
    road.labels.map((label) => ({
      ...label,
      end: label.x + 7 * `${label.name} ${label.amount}`.length,
    }))

  it('stand over their own dashes and clear of each other', () => {
    for (const size of [PHONE, WIDE]) {
      const road = drawRoad(CAR, size)
      const names = boxes(road)
      expect(names.map((name) => name.key)).toContain('fuel')
      for (const name of names) {
        const own = road.dashes.filter(
          (dash) => dash.key === name.key && dash.x > name.x - 1 && dash.x < name.end + 1
        )
        expect(own.length, name.key).toBeGreaterThan(0)
        expect(name.x).toBeGreaterThanOrEqual(0)
      }
      names.forEach((a, i) => {
        for (const b of names.slice(i + 1)) {
          expect(a.y !== b.y || a.x >= b.end - 8 || b.x >= a.end - 8, `${a.key} ${b.key}`).toBe(
            true
          )
        }
      })
    }
  })

  it('are left out where they would stand over other parts, or shortened when that helps', () => {
    const long: RoadPart = {
      key: 'service',
      steps: 3,
      names: ['Service and repairs of the car', 'Service'],
      amount: '3 c',
    }
    const names = drawRoad(
      [part('fuel', 10), long, part('x', 1, 'Money tied up'), part('y', 9)],
      WIDE
    ).labels
    expect(names.find((name) => name.key === 'service')?.name).toBe('Service')
    expect(names.some((name) => name.key === 'x')).toBe(false)
  })
})
