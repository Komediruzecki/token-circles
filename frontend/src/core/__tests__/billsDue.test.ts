/**
 * What bills still ask for this month, and what they have been paid (shared/billsDue.ts): the
 * figure under "Remaining <Month>" on Bills and the bills in the Budgets forecast. Invented bills,
 * on 21 December 2026.
 */
import { describe, expect, it } from 'vitest'
import {
  billsByCategory,
  datesLeftThisMonth,
  leftThisMonth,
  paymentsThisMonth,
} from '../../../../shared/billsDue'

const TODAY = '2026-12-21'

function bill(fields: Record<string, unknown>) {
  return {
    amount: 10,
    frequency: 'monthly',
    is_active: 1,
    category_id: 5,
    last_paid_date: null,
    ...fields,
  }
}

describe('the dates left this month', () => {
  it('counts a yearly bill due this month at its full amount, and one due next month not at all', () => {
    const late = bill({ amount: 310, frequency: 'yearly', due_date: '2025-12-28' })
    const january = bill({ amount: 310, frequency: 'yearly', due_date: '2026-01-01' })
    expect(datesLeftThisMonth(late, TODAY)).toEqual(['2026-12-28'])
    expect(datesLeftThisMonth(january, TODAY)).toEqual([])
    expect(leftThisMonth([late, january], TODAY)).toMatchObject({ amount: 310, payments: 1 })
  })

  it('keeps an overdue date and leaves a paid one out', () => {
    const overdue = bill({ due_date: '2026-10-10', last_paid_date: '2026-11-10' })
    const paid = bill({ due_date: '2026-10-10', last_paid_date: '2026-12-10' })
    expect(datesLeftThisMonth(overdue, TODAY)).toEqual(['2026-12-10'])
    expect(datesLeftThisMonth(paid, TODAY)).toEqual([])
  })

  it('counts a monthly bill once a month, as the list does', () => {
    // Due on the 30th, last paid in October. The list reads it due on 30 December; 30 November
    // is a missed payment, which Bills asks about apart (shared/billMissed.ts).
    const behind = bill({ due_date: '2026-09-30', last_paid_date: '2026-10-30' })
    expect(datesLeftThisMonth(behind, TODAY)).toEqual(['2026-12-30'])
  })

  it('counts a weekly bill once for each date left', () => {
    // Mondays from 7 December, paid for the 14th: the 21st and the 28th are left.
    const weekly = bill({
      frequency: 'weekly',
      due_date: '2026-12-07',
      last_paid_date: '2026-12-14',
    })
    expect(datesLeftThisMonth(weekly, TODAY)).toEqual(['2026-12-21', '2026-12-28'])
    expect(leftThisMonth([weekly], TODAY)).toMatchObject({ amount: 20, payments: 2, bills: 1 })
  })

  it('asks nothing of a paused bill', () => {
    const paused = bill({ is_active: 0, due_date: '2026-12-25' })
    expect(leftThisMonth([paused], TODAY)).toEqual({ amount: 0, payments: 0, bills: 0, paid: 0 })
  })

  it('reads the month on the last day of a short month and across the year', () => {
    const due31 = bill({ due_date: '2026-01-31', last_paid_date: '2026-01-31' })
    expect(datesLeftThisMonth(due31, '2027-02-01')).toEqual(['2027-02-28'])
    expect(datesLeftThisMonth(due31, '2026-12-31')).toEqual(['2026-12-31'])
  })
})

describe('the payments this month', () => {
  it('counts a date paid this month, and a payment made ahead of a date next month', () => {
    const rent = bill({ amount: 900, due_date: '2026-06-01', last_paid_date: '2026-12-01' })
    // Due on 1 January for the first time, paid on 20 December.
    const ahead = bill({ amount: 50, due_date: '2027-01-01', last_paid_date: '2026-12-20' })
    const lastMonth = bill({ due_date: '2026-06-25', last_paid_date: '2026-11-25' })
    expect(paymentsThisMonth(rent, TODAY)).toBe(1)
    expect(paymentsThisMonth(ahead, TODAY)).toBe(1)
    expect(paymentsThisMonth(lastMonth, TODAY)).toBe(0)
  })

  it('adds up each category’s bills: what is left and what is paid', () => {
    const byCategory = billsByCategory(
      [
        bill({ amount: 900, category_id: 1, due_date: '2026-06-01', last_paid_date: '2026-12-01' }),
        bill({ amount: 3, category_id: 2, due_date: '2026-06-22', last_paid_date: '2026-11-22' }),
        bill({ amount: 9, category_id: 2, due_date: '2026-06-08', last_paid_date: '2026-12-08' }),
        bill({ amount: 7, category_id: null, due_date: '2026-06-23' }),
      ],
      TODAY
    )
    expect([...byCategory]).toEqual([
      [1, { left: 0, paid: 900 }],
      [2, { left: 3, paid: 9 }],
    ])
  })
})
