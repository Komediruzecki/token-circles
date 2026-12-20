/**
 * The sliders' scales: a slider's position is a step on a fixed list of values, fine where most
 * people are and coarser beyond, and a value typed beyond the list is left as it is.
 */
import { describe, expect, it } from 'vitest'
import {
  bandedScale,
  DOWN_PAYMENT_SCALE,
  EMERGENCY_SAVINGS_SCALE,
  HOME_PRICE_SCALE,
  INITIAL_INVESTMENT_SCALE,
  MONTHLY_SAVING_SCALE,
  MONTHLY_SPENDING_SCALE,
  pageStep,
  positionOf,
  valueAt,
} from '../sliderScale'
import type { SliderScale } from '../sliderScale'

const SCALES: Record<string, SliderScale> = {
  MONTHLY_SAVING_SCALE,
  MONTHLY_SPENDING_SCALE,
  EMERGENCY_SAVINGS_SCALE,
  INITIAL_INVESTMENT_SCALE,
  HOME_PRICE_SCALE,
  DOWN_PAYMENT_SCALE,
}

/** The gaps between neighbouring values, from the first value up to `to`. */
function gapsUpTo(scale: SliderScale, from: number, to: number): Set<number> {
  const gaps = new Set<number>()
  for (let i = 1; i < scale.values.length; i++) {
    const lo = scale.values[i - 1]!
    if (lo >= from && scale.values[i]! <= to) gaps.add(scale.values[i]! - lo)
  }
  return gaps
}

describe.each(Object.entries(SCALES))('%s', (_name, scale) => {
  it('rises at every step, from its first value to its last', () => {
    for (let i = 1; i < scale.values.length; i++) {
      expect(scale.values[i]!).toBeGreaterThan(scale.values[i - 1]!)
    }
    expect(valueAt(scale, 0)).toBe(scale.min)
    expect(valueAt(scale, scale.last)).toBe(scale.max)
  })

  it('reads every value back at its own position', () => {
    scale.values.forEach((value, i) => {
      expect(positionOf(scale, value)).toBe(i)
    })
  })

  it('leaves a value typed above its last at the end, and the value unchanged', () => {
    const typed = scale.max * 20
    expect(positionOf(scale, typed)).toBe(scale.last)
    expect(typed).toBe(scale.max * 20)
    expect(positionOf(scale, scale.min - 1)).toBe(0)
    expect(positionOf(scale, Number.NaN)).toBe(0)
  })

  it('has between 90 and 200 steps: fine enough for a finger, short enough for the keys', () => {
    expect(scale.last).toBeGreaterThanOrEqual(90)
    expect(scale.last).toBeLessThanOrEqual(200)
  })
})

describe('the monthly saving scale', () => {
  const s = MONTHLY_SAVING_SCALE

  it('steps by 10 up to 500, by 25 up to 2,000 and by 50 up to 5,000', () => {
    expect([...gapsUpTo(s, 0, 500)]).toEqual([10])
    expect([...gapsUpTo(s, 500, 2000)]).toEqual([25])
    expect([...gapsUpTo(s, 2000, 5000)]).toEqual([50])
    expect(s.min).toBe(0)
    expect(s.max).toBe(5000)
    expect(s.last).toBe(170)
  })

  it('gives the range most people save in most of its travel', () => {
    // Up to 2,000 a month takes 110 of the 170 steps: about two thirds of the track.
    expect(positionOf(s, 2000) / s.last).toBeGreaterThan(0.6)
    expect(positionOf(s, 500)).toBe(50)
  })

  it('reads a typed value between two steps at the nearer one', () => {
    expect(valueAt(s, positionOf(s, 1234))).toBe(1225)
    expect(valueAt(s, positionOf(s, 1240))).toBe(1250)
    expect(valueAt(s, positionOf(s, 3))).toBe(0)
  })

  it('rounds a position between two steps, and keeps one past either end on the scale', () => {
    expect(valueAt(s, 50.4)).toBe(500)
    expect(valueAt(s, -3)).toBe(0)
    expect(valueAt(s, 999)).toBe(5000)
  })

  it('pages to the next round amount of its band', () => {
    expect(pageStep(s, 200, 1)).toBe(300)
    expect(pageStep(s, 480, 1)).toBe(500)
    expect(pageStep(s, 500, 1)).toBe(750)
    expect(pageStep(s, 525, 1)).toBe(750)
    expect(pageStep(s, 1900, 1)).toBe(2000)
    expect(pageStep(s, 3000, 1)).toBe(3500)
    expect(pageStep(s, 4800, 1)).toBe(5000)
    expect(pageStep(s, 5000, 1)).toBe(5000)

    expect(pageStep(s, 750, -1)).toBe(500)
    expect(pageStep(s, 500, -1)).toBe(400)
    expect(pageStep(s, 520, -1)).toBe(500)
    expect(pageStep(s, 2000, -1)).toBe(1750)
    expect(pageStep(s, 50, -1)).toBe(0)
    expect(pageStep(s, 0, -1)).toBe(0)
  })

  it('pages from a typed value beyond its last back onto the scale, or not at all', () => {
    expect(pageStep(s, 12000, 1)).toBe(12000)
    expect(pageStep(s, 12000, -1)).toBe(4500)
    expect(pageStep(s, -200, -1)).toBe(-200)
    expect(pageStep(s, -200, 1)).toBe(100)
  })
})

describe('bandedScale', () => {
  it('starts at its first value and ends on each band edge', () => {
    const s = bandedScale(50, [
      { to: 100, step: 10, page: 50 },
      { to: 200, step: 25, page: 50 },
    ])
    expect(s.values).toEqual([50, 60, 70, 80, 90, 100, 125, 150, 175, 200])
  })

  it('refuses a band whose step does not divide it, or whose page is not a whole number of steps', () => {
    expect(() => bandedScale(0, [{ to: 105, step: 10, page: 50 }])).toThrow()
    expect(() => bandedScale(0, [{ to: 100, step: 10, page: 25 }])).toThrow()
  })
})
