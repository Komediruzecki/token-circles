/** One turn of the ring is one stop, a tap goes where it was tapped, and the days run clockwise. */
import { describe, expect, it } from 'vitest'
import { DAYS } from '../month'
import {
  dayAt,
  daysBetween,
  held,
  LAST_STOP,
  nearestStop,
  OFFER,
  settled,
  STEPS,
  stopAt,
  turnTime,
} from '../turn'

describe('the turn of the month', () => {
  it('goes one stop on, however far the finger goes', () => {
    for (let from = 0; from < LAST_STOP; from++) {
      const day = held(DAYS + 1, from)
      expect(day - STEPS[from + 1]!.day, `from ${from}`).toBeLessThan(0.6)
      expect(settled(day, DAYS, from)).toBe(from + 1)
    }
  })

  it('goes one stop back, however far the finger goes', () => {
    for (let from = 1; from <= LAST_STOP; from++) {
      const day = held(1, from)
      expect(settled(day, 1 - STEPS[from]!.day, from)).toBe(from - 1)
    }
  })

  it('ends on the last day of the month, never on the offer', () => {
    expect(held(DAYS + 1, LAST_STOP)).toBe(DAYS)
    expect(settled(DAYS, 1, LAST_STOP)).toBe(LAST_STOP)
    expect(LAST_STOP).toBe(OFFER - 1)
  })

  it('takes a short turn as meant, and a twitch as nothing', () => {
    expect(settled(10, 1, 3)).toBe(4)
    expect(settled(9.5, 0.5, 3)).toBe(3)
    expect(settled(8.5, -0.9, 3)).toBe(2)
  })

  it('shows a screen from half a day before its day', () => {
    expect(stopAt(3.4)).toBe(0)
    expect(stopAt(3.5)).toBe(1)
    expect(stopAt(DAYS)).toBe(LAST_STOP)
  })

  it('reads the day off an angle, the 1st just right of the top', () => {
    expect(dayAt(-Math.PI / 2)).toBe(1)
    expect(dayAt(0)).toBeCloseTo(DAYS / 4)
    expect(dayAt(Math.PI)).toBeCloseTo((DAYS * 3) / 4)
    expect(nearestStop(dayAt(Math.PI))).toBe(5)
  })

  it('goes the short way over the line between two turns', () => {
    expect(daysBetween(3, -3)).toBeCloseTo(((Math.PI * 2 - 6) / (Math.PI * 2)) * DAYS)
    expect(daysBetween(-3, 3)).toBeLessThan(0)
  })

  it('takes longer for a longer way, and no time for none', () => {
    expect(turnTime(31, 31)).toBe(0)
    expect(turnTime(4, 6)).toBe(420)
    expect(turnTime(9, 18)).toBe(900)
  })
})
