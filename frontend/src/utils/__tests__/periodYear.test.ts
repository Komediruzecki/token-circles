/**
 * A whole calendar year as a period: the year pill in the picker, the header arrows that step it,
 * and the URL that keeps it.
 *
 * The current year is the one exception. Its whole-year view is Year to date, the pill that was
 * already there, so stepping into the current year lands on Year to date and stepping out of Year
 * to date lands on a whole year.
 */
import { describe, expect, it } from 'vitest'
import {
  fromPill,
  label,
  parsePeriod,
  serializePeriod,
  shift,
  stepLabel,
  toRange,
  wholeYear,
  yearPeriod,
  yearPill,
} from '../period'
import type { Period } from '../period'

const NOW = new Date(2026, 6, 13) // 13 Jul 2026

/** Days in an inclusive ISO range. */
const days = ({ from, to }: { from: string; to: string }) =>
  Math.round(
    (new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000
  ) + 1

describe('a whole year', () => {
  it('runs 1 January to 31 December', () => {
    expect(toRange(wholeYear(2025, NOW), NOW)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(label(wholeYear(2025, NOW))).toBe('2025')
  })

  it('counts 29 February in a leap year and not otherwise', () => {
    expect(days(toRange(wholeYear(2024, NOW), NOW))).toBe(366)
    expect(days(toRange(wholeYear(2025, NOW), NOW))).toBe(365)
    expect(days(toRange(wholeYear(2000, NOW), NOW))).toBe(366)
    expect(days(toRange(wholeYear(2100, new Date(2101, 0, 5)), NOW))).toBe(365)
  })

  it('is Year to date for the current year, ending today', () => {
    expect(wholeYear(2026, NOW)).toEqual(fromPill('ytd', NOW))
    expect(toRange(wholeYear(2026, NOW), NOW)).toEqual({ from: '2026-01-01', to: '2026-07-13' })
  })

  it('keeps 29 February when today is that day', () => {
    const leapDay = new Date(2028, 1, 29)
    expect(toRange(wholeYear(2028, leapDay), leapDay)).toEqual({
      from: '2028-01-01',
      to: '2028-02-29',
    })
  })
})

describe('the arrows in year mode', () => {
  it('step a past year by one year', () => {
    expect(shift(yearPeriod(2024), -1, NOW)).toEqual(yearPeriod(2023))
    expect(shift(yearPeriod(2024), 1, NOW)).toEqual(yearPeriod(2025))
  })

  it('cross into the current year as Year to date, and back out as a whole year', () => {
    const ytd = shift(yearPeriod(2025), 1, NOW)
    expect(ytd).toEqual(fromPill('ytd', NOW))
    expect(shift(ytd, -1, NOW)).toEqual(yearPeriod(2025))
  })

  it('step Year to date by a year, not by its own length', () => {
    // Before, Year to date stepped back 194 days and became an unnamed custom range.
    expect(shift(fromPill('ytd', NOW), -1, NOW)).toEqual(yearPeriod(2025))
    expect(shift(fromPill('ytd', NOW), 1, NOW)).toEqual(yearPeriod(2027))
  })

  it('walk back through several year boundaries and return to Year to date', () => {
    let p: Period = fromPill('ytd', NOW)
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      p = shift(p, -1, NOW)
      seen.push(label(p))
    }
    expect(seen).toEqual(['2025', '2024', '2023'])
    for (let i = 0; i < 3; i++) p = shift(p, 1, NOW)
    expect(p).toEqual(fromPill('ytd', NOW))
  })

  it('are named for what they step', () => {
    expect(stepLabel(yearPeriod(2024), -1)).toBe('Previous year')
    expect(stepLabel(yearPeriod(2024), 1)).toBe('Next year')
    expect(stepLabel(fromPill('ytd', NOW), -1)).toBe('Previous year')
    expect(stepLabel(fromPill('thisMonth', NOW), -1)).toBe('Previous month')
    expect(stepLabel(fromPill('thisMonth', NOW), 1)).toBe('Next month')
    expect(stepLabel(fromPill('last30', NOW), 1)).toBe('Next period')
  })
})

describe('the year pill', () => {
  it('names the year it selects', () => {
    expect(yearPill(2025, NOW)).toEqual({
      label: '2025',
      title: 'All of 2025, January to December',
    })
  })

  it('is not offered for the current year, where Year to date already is', () => {
    expect(yearPill(2026, NOW)).toBeNull()
  })
})

describe('a year in the URL', () => {
  it('round-trips a past year', () => {
    expect(serializePeriod(yearPeriod(2024))).toEqual({ period: '2024' })
    expect(parsePeriod({ period: '2024' }, NOW)).toEqual(yearPeriod(2024))
  })

  it('reads the current year as Year to date', () => {
    expect(parsePeriod({ period: '2026' }, NOW)).toEqual(fromPill('ytd', NOW))
  })
})
