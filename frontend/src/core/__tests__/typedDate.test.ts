import { describe, expect, it } from 'vitest'
import { readTypedDate } from '../typedDate'
import type { TypedDateOptions } from '../typedDate'

const today = '2026-12-28'
const read = (text: string, options: Partial<TypedDateOptions> = {}) =>
  readTypedDate(text, {
    today,
    looks: 'ahead',
    words: { today, tomorrow: '2026-12-29' },
    ...options,
  })

describe('a day as people type it', () => {
  it.each([
    ['15.12.2026', '2026-12-15'],
    ['15/12/26', '2026-12-15'],
    ['15-12-2026', '2026-12-15'],
    ['15 12 2026', '2026-12-15'],
    ['2026-12-15', '2026-12-15'],
    ['2026/2/5', '2026-02-05'],
    ['15 Dec 2026', '2026-12-15'],
    ['December 15, 2026', '2026-12-15'],
    ['15 december', '2026-12-15'],
    // Only the day can be above 12.
    ['12/25/2026', '2026-12-25'],
    ['1.6.99', '1999-06-01'],
    ['tomorrow', '2026-12-29'],
    [' Today ', '2026-12-28'],
  ])('%s is %s', (typed, day) => {
    expect(read(typed)).toBe(day)
  })

  it('takes the year that puts it nearest to today', () => {
    expect(read('3 1')).toBe('2027-01-03')
    expect(read('3.12.')).toBe('2026-12-03')
    expect(read('28 dec', { today: '2027-01-02' })).toBe('2026-12-28')
  })

  it('takes the last one there was for what has happened already', () => {
    const bought = (text: string) => read(text, { looks: 'behind' })
    expect(bought('12 feb')).toBe('2026-02-12')
    expect(bought('20 1')).toBe('2026-01-20')
    expect(bought('3.12.')).toBe('2026-12-03')
    // A few days ahead is what it says: a payment dated next week.
    expect(bought('3 1')).toBe('2027-01-03')
    expect(bought('12 feb 2027')).toBe('2027-02-12')
  })

  it.each([
    ['ahead', '2026-12-28', '2028-02-29'],
    ['far', '2026-12-28', '2028-02-29'],
    // Just gone by, as a bill that is overdue.
    ['ahead', '2028-03-05', '2028-02-29'],
    ['behind', '2026-12-28', '2024-02-29'],
    // 2100 has none.
    ['ahead', '2097-06-01', '2104-02-29'],
    ['behind', '2103-06-01', '2096-02-29'],
  ] as const)('finds the 29 February for %s on %s', (looks, on, day) => {
    expect(read('29 feb', { looks, today: on })).toBe(day)
  })

  it.each([
    // The next one there is for what is due, today among them.
    ['28', 'ahead', '2026-12-28', '2026-12-28'],
    ['30', 'ahead', '2026-12-28', '2026-12-30'],
    ['15', 'ahead', '2026-12-28', '2027-01-15'],
    ['15', 'far', '2026-12-28', '2027-01-15'],
    // February has no 30th.
    ['30', 'ahead', '2027-01-31', '2027-03-30'],
    // The last one there was for what happened.
    ['28', 'behind', '2026-12-28', '2026-12-28'],
    ['15', 'behind', '2026-12-28', '2026-12-15'],
    ['30', 'behind', '2026-12-28', '2026-11-30'],
    ['31', 'behind', '2026-12-28', '2026-10-31'],
    ['3', 'behind', '2027-01-02', '2026-12-03'],
  ] as const)('takes "%s" alone, looking %s on %s, for %s', (typed, looks, on, day) => {
    expect(read(typed, { looks, today: on })).toBe(day)
  })

  it.each([
    // Of another month it is that month's, also where it has none.
    ['15', 'ahead', '2027-03-10', '2027-03-15'],
    ['15', 'ahead', '2026-10-10', '2026-10-15'],
    ['31', 'ahead', '2027-02-10', ''],
    ['31', 'behind', '2026-03-10', '2026-03-31'],
    // Of this one it is the next, or the last there was.
    ['15', 'ahead', '2026-12-30', '2027-01-15'],
    ['30', 'behind', '2026-12-20', '2026-11-30'],
    // Overdue before, and overdue after. Dated ahead before, and ahead after.
    ['15', 'ahead', '2026-12-10', '2026-12-15'],
    ['31', 'behind', '2026-12-30', '2026-12-31'],
  ] as const)('takes "%s" alone, looking %s, typed over %s, for "%s"', (typed, looks, was, day) => {
    expect(read(typed, { looks, insteadOf: was })).toBe(day)
  })

  it.each([
    '',
    '  ',
    'soon',
    '30.2.2026',
    '32',
    '15 13 2026',
    '1 2 3 4',
    'dec',
    '15 dec 2026 9',
    '0.1.',
  ])('names no day: "%s"', (typed) => {
    expect(read(typed)).toBe('')
  })
})
