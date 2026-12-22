/**
 * A print's twelve months in money (core/prints/money.ts): the figures Progress says beside the
 * drawing, which itself never holds one. Invented entries.
 */
import { describe, expect, it } from 'vitest'
import { bestOf, moneyByMonth, spanOf, yearLabel, yearTitle, yearTitleShort } from '../prints/money'
import type { TransactionType } from '../../types/models'

const entry = (
  date: string,
  type: TransactionType,
  amount: number,
  category_id: number | null = null,
  more: { amount_local?: number } = {}
) => ({ date, type, amount, category_id, ...more })

const CATEGORIES = [
  { id: 1, name: 'Rent' },
  { id: 2, name: 'Groceries' },
  { id: 9, name: 'Lent', exclude_from_totals: 1 },
]

const month = (m: string, pay: number, rent: number, food: number) => [
  entry(`${m}-01`, 'income', pay),
  entry(`${m}-02`, 'expense', rent, 1),
  entry(`${m}-03`, 'expense', food, 2),
]

describe('a span of months in money', () => {
  it('adds up what came in, what was spent and what was kept, in cents', () => {
    const read = moneyByMonth({
      transactions: [
        ...month('2026-01', 1000.1, 600.2, 0.1),
        ...month('2026-02', 1000.2, 600, 0.2),
      ],
      trackedMonths: ['2026-01', '2026-02'],
      categories: CATEGORIES,
    })
    const span = spanOf(read, '2026-01', 2)
    expect(span).toMatchObject({ cameIn: 2000.3, spent: 1200.5, kept: 799.8, entries: 6 })
    expect(span.months.map((m) => [m.month, m.kept, m.tracked])).toEqual([
      ['2026-01', 399.8, true],
      ['2026-02', 400, true],
    ])
    expect(span.top).toEqual({ id: 1, total: 1200.2 })
  })

  it('leaves out what the totals leave out, and still counts the entry', () => {
    const read = moneyByMonth({
      transactions: [...month('2026-01', 1000, 600, 100), entry('2026-01-09', 'expense', 5000, 9)],
      trackedMonths: ['2026-01'],
      categories: CATEGORIES,
    })
    expect(spanOf(read, '2026-01', 1)).toMatchObject({ spent: 700, kept: 300, entries: 4 })
  })

  it('takes a deduction off income, ignores transfers, and reads the base-currency amount', () => {
    const read = moneyByMonth({
      transactions: [
        entry('2026-01-01', 'income', 2000),
        entry('2026-01-01', 'deduction', 300),
        entry('2026-01-05', 'transfer', 400),
        entry('2026-01-06', 'expense', 1000, 1, { amount_local: 140 }),
      ],
      trackedMonths: [],
      categories: CATEGORIES,
    })
    expect(spanOf(read, '2026-01', 1)).toMatchObject({ cameIn: 1700, spent: 140, kept: 1560 })
  })

  it('holds a month with nothing in it, and one that lost money', () => {
    const read = moneyByMonth({
      transactions: month('2026-02', 500, 900, 100),
      trackedMonths: [],
      categories: CATEGORIES,
    })
    const span = spanOf(read, '2026-01', 3)
    expect(span.kept).toBe(-500)
    expect(span.months.map((m) => [m.entries, m.kept])).toEqual([
      [0, 0],
      [3, -500],
      [0, 0],
    ])
    expect(bestOf(span)).toBeNull()
    expect(spanOf(read, '2020-01', 12)).toMatchObject({ kept: 0, entries: 0, top: null })
  })
})

describe('the best month', () => {
  const span = spanOf(
    moneyByMonth({
      transactions: [...month('2026-01', 900, 600, 100), ...month('2026-03', 1000, 600, 100)],
      trackedMonths: [],
      categories: CATEGORIES,
    }),
    '2026-01',
    12
  )

  it('is the one that kept the most', () => {
    expect(bestOf(span)).toEqual({ month: '2026-03', kept: 300 })
  })

  it('is never a month still to come', () => {
    expect(bestOf(span, '2026-02')).toEqual({ month: '2026-01', kept: 200 })
  })
})

describe('what a year is called', () => {
  it('is its number when it starts in January, and its months when it does not', () => {
    expect([yearTitle('2026-01'), yearLabel('2026-01')]).toEqual(['2026', '2026'])
    expect([yearTitle('2025-06'), yearLabel('2025-06')]).toEqual([
      'June 2025 to May 2026',
      '2025/26',
    ])
    expect(yearLabel('1999-06')).toBe('1999/00')
    expect(['2026-01', '2025-12'].map(yearTitleShort)).toEqual(['2026', 'Dec 2025 to Nov 2026'])
  })
})
