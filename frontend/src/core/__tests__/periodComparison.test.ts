/**
 * shared/periodComparison.ts: a change line compares like with like. It used to set the days of a
 * month so far against the whole of the month before.
 */
import { describe, expect, it } from 'vitest'
import { comparedLabel, periodComparison } from '../../../../shared/periodComparison'

const DEC = { from: '2026-12-01', to: '2026-12-31' }

describe('periodComparison, a month', () => {
  it('compares a running month with the same days of the month before', () => {
    expect(periodComparison('month', DEC, '2026-12-21')).toEqual({
      current: { from: '2026-12-01', to: '2026-12-21' },
      previous: { from: '2026-11-01', to: '2026-11-21' },
      partial: true,
    })
  })

  it('cuts the 31st at the end of a shorter month before, and calls that whole', () => {
    const march = { from: '2027-03-01', to: '2027-03-31' }
    expect(periodComparison('month', march, '2027-03-31')).toEqual({
      current: { from: '2027-03-01', to: '2027-03-31' },
      previous: { from: '2027-02-01', to: '2027-02-28' },
      partial: false,
    })
    expect(periodComparison('month', march, '2027-03-29')?.previous).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    })
    // A leap year's February holds the 29th.
    expect(
      periodComparison('month', { from: '2028-03-01', to: '2028-03-31' }, '2028-03-30')?.previous
    ).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('compares January with December of the year before', () => {
    expect(
      periodComparison('month', { from: '2027-01-01', to: '2027-01-31' }, '2027-01-09')
    ).toEqual({
      current: { from: '2027-01-01', to: '2027-01-09' },
      previous: { from: '2026-12-01', to: '2026-12-09' },
      partial: true,
    })
  })

  it('compares a finished month whole with whole', () => {
    expect(
      periodComparison('month', { from: '2026-11-01', to: '2026-11-30' }, '2026-12-21')
    ).toEqual({
      current: { from: '2026-11-01', to: '2026-11-30' },
      previous: { from: '2026-10-01', to: '2026-10-31' },
      partial: false,
    })
  })

  it('compares a month that has not started with nothing', () => {
    expect(periodComparison('month', { from: '2027-01-01', to: '2027-01-31' }, '2026-12-21')).toBe(
      null
    )
  })

  it('counts the first day as a day of its own', () => {
    expect(periodComparison('month', DEC, '2026-12-01')?.previous).toEqual({
      from: '2026-11-01',
      to: '2026-11-01',
    })
  })
})

describe('periodComparison, a year', () => {
  const Y2026 = { from: '2026-01-01', to: '2026-12-31' }

  it('compares a running year with the same days of the year before', () => {
    expect(periodComparison('year', Y2026, '2026-12-21')).toEqual({
      current: { from: '2026-01-01', to: '2026-12-21' },
      previous: { from: '2025-01-01', to: '2025-12-21' },
      partial: true,
    })
  })

  it('cuts 29 February at 28 February of a year without one', () => {
    expect(
      periodComparison('year', { from: '2028-01-01', to: '2028-12-31' }, '2028-02-29')?.previous
    ).toEqual({ from: '2027-01-01', to: '2027-02-28' })
  })

  it('compares a finished year whole with whole', () => {
    expect(
      periodComparison('year', { from: '2025-01-01', to: '2025-12-31' }, '2026-12-21')
    ).toEqual({
      current: { from: '2025-01-01', to: '2025-12-31' },
      previous: { from: '2024-01-01', to: '2024-12-31' },
      partial: false,
    })
  })
})

describe('comparedLabel', () => {
  it('names part of a month by its days, and a whole one by its name', () => {
    expect(comparedLabel('month', periodComparison('month', DEC, '2026-12-21')!)).toBe('1–21 Nov')
    expect(comparedLabel('month', periodComparison('month', DEC, '2026-12-01')!)).toBe('1 Nov')
    expect(
      comparedLabel(
        'month',
        periodComparison('month', { from: '2026-11-01', to: '2026-11-30' }, '2026-12-21')!
      )
    ).toBe('Oct')
    expect(comparedLabel('month', periodComparison('month', DEC, '2026-12-21')!, true)).toBe(
      '1–21 Nov 2026'
    )
    expect(comparedLabel('month', periodComparison('month', DEC, '2026-12-01')!, true)).toBe(
      '1 Nov 2026'
    )
    expect(comparedLabel('month', periodComparison('month', DEC, '2027-01-02')!, true)).toBe(
      'Nov 2026'
    )
  })

  it('names part of a year by its days, and a whole one by its number', () => {
    const y = { from: '2026-01-01', to: '2026-12-31' }
    expect(comparedLabel('year', periodComparison('year', y, '2026-12-21')!)).toBe(
      '1 Jan–21 Dec 2025'
    )
    expect(comparedLabel('year', periodComparison('year', y, '2027-01-02')!)).toBe('2025')
  })
})
