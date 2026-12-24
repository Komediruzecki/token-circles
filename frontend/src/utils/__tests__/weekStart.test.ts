/**
 * The day a week starts on (utils/weekStart.ts): the person's region's, Monday when it is not
 * known. Bills started on Sunday and the Dashboard's grid and the period picker on Monday.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  cellsAfterMonth,
  rememberWeekRegion,
  weekdayColumn,
  weekdayNames,
  weekStart,
  weekStartOf,
} from '../weekStart'

afterEach(() => {
  rememberWeekRegion(null)
})

describe('the week start', () => {
  it('is Sunday in the United States and Monday elsewhere, and while nothing is known', () => {
    expect(weekStartOf('US')).toBe(0)
    for (const region of ['DE', 'HR', 'EU27', 'UK', null, undefined, 'XX']) {
      expect(weekStartOf(region)).toBe(1)
    }
    expect(weekStart()).toBe(1)
  })

  it('follows the region the circles last worked out, and keeps it for the next visit', () => {
    rememberWeekRegion('US')
    expect(weekStart()).toBe(0)
    expect(localStorage.getItem('week_start_region')).toBe('US')
    rememberWeekRegion('HR')
    expect(weekStart()).toBe(1)
  })

  it('puts each weekday in its column, and names the days in that order', () => {
    // 1 December 2026 is a Tuesday (2).
    expect(weekdayColumn(2, 1)).toBe(1)
    expect(weekdayColumn(2, 0)).toBe(2)
    expect(weekdayColumn(0, 1)).toBe(6)
    expect(weekdayColumn(0, 0)).toBe(0)
    expect(weekdayNames(1)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(weekdayNames(0)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
  })

  it('fills the last week of every month, whichever day the week starts on', () => {
    // 28 years, after which the calendar's weekdays repeat.
    for (const start of [0, 1] as const) {
      for (let month = 0; month < 28 * 12; month++) {
        const last = new Date(2020, month + 1, 0)
        const column = weekdayColumn(new Date(2020, month, 1).getDay(), start)
        const after = cellsAfterMonth(column, last.getDate())
        const named = `${last.getFullYear()}-${last.getMonth() + 1}, weeks from day ${start}`
        expect((column + last.getDate() + after) % 7, named).toBe(0)
        expect(after, named).toBe(6 - weekdayColumn(last.getDay(), start))
      }
    }
  })

  it('adds nothing to a month that ends with its week', () => {
    // February 2027 is four whole weeks from Monday.
    expect(cellsAfterMonth(0, 28)).toBe(0)
  })
})
