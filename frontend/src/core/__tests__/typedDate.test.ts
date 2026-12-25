import { describe, expect, it } from 'vitest'
import { readTypedDate } from '../typedDate'

const today = '2026-12-28'
const read = (text: string, month?: string) =>
  readTypedDate(text, { today, month, words: { today, tomorrow: '2026-12-29' } })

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
    expect(readTypedDate('28 dec', { today: '2027-01-02' })).toBe('2026-12-28')
    // 2028 is the only year near it that has one.
    expect(readTypedDate('29 2', { today: '2027-12-28' })).toBe('2028-02-29')
  })

  it('takes the last one there was for what has happened already', () => {
    const bought = (text: string) => readTypedDate(text, { today, happened: true })
    expect(bought('12 feb')).toBe('2026-02-12')
    expect(bought('20 1')).toBe('2026-01-20')
    expect(bought('3.12.')).toBe('2026-12-03')
    // A few days ahead is what it says: a payment dated next week.
    expect(bought('3 1')).toBe('2027-01-03')
    expect(bought('29 2')).toBe('2024-02-29')
    expect(bought('12 feb 2027')).toBe('2027-02-12')
  })

  it('takes a day alone from the month the calendar shows', () => {
    expect(read('15')).toBe('2026-12-15')
    expect(read('15', '2027-03')).toBe('2027-03-15')
    expect(read('31', '2027-02')).toBe('')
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
