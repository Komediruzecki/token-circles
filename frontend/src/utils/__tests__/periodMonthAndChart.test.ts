/**
 * Two ways a page reads the period another page picked.
 *
 * monthIn: a monthly page (Budgets, the Dashboard's Spending view) shows one month. A carried
 * year or range used to resolve to the month it starts in, so Budgets showed January under a
 * "2025" label. Now it is the month in the period that is today, else the period's last month.
 *
 * chartWindow: the dates a chart of monthly bars covers. The Dashboard's bars were always the last
 * twelve months, so with 2025 picked they were this year's, and a bar opened a month of this year.
 */
import { describe, expect, it } from 'vitest'
import { chartWindow, fromPill, label, monthIn, monthPeriod, yearPeriod } from '../period'
import type { Period } from '../period'

const NOW = new Date(2026, 11, 17) // 17 Dec 2026

describe('monthIn', () => {
  it('keeps a month as it is', () => {
    expect(monthIn(monthPeriod(2025, 2), NOW)).toEqual({ mode: 'month', year: 2025, month: 2 })
  })

  it('takes the last month of a past year, not its first', () => {
    const month = monthIn(yearPeriod(2025), NOW)
    expect(month).toEqual({ mode: 'month', year: 2025, month: 11 })
    expect(label(month, NOW)).toBe('December 2025')
  })

  it('takes this month for a range that has today: Year to date, Last 30 days, All time', () => {
    for (const pill of ['ytd', 'last30', 'all'] as const) {
      expect(monthIn(fromPill(pill, NOW), NOW), pill).toEqual({
        mode: 'month',
        year: 2026,
        month: 11,
      })
    }
  })

  it("takes a past range's last month", () => {
    const range: Period = {
      mode: 'range',
      year: 2025,
      from: '2025-11-10',
      to: '2026-02-03',
      preset: 'custom',
    }
    expect(monthIn(range, NOW)).toEqual({ mode: 'month', year: 2026, month: 1 })
  })
})

describe('chartWindow', () => {
  it('is the twelve months of a past year', () => {
    expect(chartWindow(yearPeriod(2025), NOW)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
  })

  it('is the twelve months up to a month, ending with it', () => {
    expect(chartWindow(monthPeriod(2025, 2), NOW)).toEqual({
      from: '2024-04-01',
      to: '2025-03-31',
    })
  })

  it('stops at today in the month that has today', () => {
    expect(chartWindow(monthPeriod(2026, 11), NOW)).toEqual({
      from: '2026-01-01',
      to: '2026-12-17',
    })
    expect(chartWindow(fromPill('ytd', NOW), NOW)).toEqual({ from: '2026-01-01', to: '2026-12-17' })
  })

  it('is a range itself, or its last twelve months when longer', () => {
    const short: Period = { mode: 'range', year: 2025, from: '2025-06-12', to: '2025-07-05' }
    expect(chartWindow(short, NOW)).toEqual({ from: '2025-06-12', to: '2025-07-05' })
    const long: Period = { mode: 'range', year: 2023, from: '2023-02-01', to: '2025-05-20' }
    expect(chartWindow(long, NOW)).toEqual({ from: '2024-06-01', to: '2025-05-20' })
  })

  it('is the last twelve months for All time', () => {
    expect(chartWindow(fromPill('all', NOW), NOW)).toEqual({ from: '2026-01-01', to: '2026-12-17' })
  })
})
