/**
 * Autopay records the payment (shared/billAutopay.ts), the rule both runtimes run after the
 * payments matcher: which bill dates get an expense and an `autopay` row on a given day, and which
 * are left alone. Invented bills and amounts throughout.
 */
import { describe, expect, it } from 'vitest'
import { autopayOn, autopayStart, autopayToRecord } from '../../../../shared/billAutopay'
import type { AutopayBill, AutopayPayment } from '../../../../shared/billAutopay'

function bill(fields: Partial<AutopayBill> = {}): AutopayBill {
  return {
    id: 1,
    amount: 9.99,
    frequency: 'monthly',
    due_date: '2026-01-15',
    last_paid_date: null,
    is_active: 1,
    autopay: 1,
    autopay_through: '2026-01-01',
    ...fields,
  }
}

const record = (today: string, bills: AutopayBill[], payments: AutopayPayment[] = []) =>
  autopayToRecord({ bills, payments, today })

describe('the date autopay records', () => {
  it('is the open date, on the day it is due and after, with the bill amount', () => {
    expect(record('2026-11-14', [bill()])).toEqual([])
    const due = {
      bill_id: 1,
      occurrence: '2026-11-15',
      amount: 9.99,
      paid_date: '2026-11-15',
    }
    expect(record('2026-11-15', [bill()])).toEqual([due])
    expect(record('2026-11-20', [bill({ amount: -9.99 })])).toEqual([due])
  })

  it('is no older than the charge window: 10 days for a monthly bill, 3 for a weekly one', () => {
    expect(record('2026-11-25', [bill()])).toHaveLength(1)
    expect(record('2026-11-26', [bill()])).toEqual([])
    const weekly = bill({ frequency: 'weekly', due_date: '2026-11-02' })
    expect(record('2026-11-19', [weekly])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-16' }),
    ])
    expect(record('2026-11-20', [weekly])).toEqual([])
    // A daily bill takes the day itself.
    expect(record('2026-11-20', [bill({ frequency: 'daily', due_date: '2026-11-01' })])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-20' }),
    ])
  })

  it('with none recorded yet, is no date before today: autopay starts from the day before', () => {
    // A bill that had autopay on before migration 0056, or restored from a file made before it.
    expect(record('2026-11-16', [bill({ autopay_through: null })])).toEqual([])
    expect(record('2026-11-15', [bill({ autopay_through: null })])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-15' }),
    ])
  })

  it('is later than the last date autopay recorded', () => {
    expect(record('2026-11-16', [bill({ autopay_through: '2026-11-15' })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay_through: '2026-10-15' })])).toHaveLength(1)
  })

  it('is none for a bill paid up, or with a payment filed under the date', () => {
    expect(record('2026-11-16', [bill({ last_paid_date: '2026-11-03' })])).toEqual([])
    // Filed under the date but counted as paid before its period began: the bill's paid date is
    // behind it, and the date is paid all the same.
    const early = bill({ last_paid_date: '2026-10-30' })
    expect(record('2026-11-16', [early], [{ bill_id: 1, occurrence: '2026-11-15' }])).toEqual([])
    // Another bill's payment does not count.
    expect(record('2026-11-16', [early], [{ bill_id: 2, occurrence: '2026-11-15' }])).toHaveLength(
      1
    )
  })

  it('is none for a bill with autopay off, a paused one, or one not due yet', () => {
    expect(record('2026-11-16', [bill({ autopay: 0 })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay: false })])).toEqual([])
    expect(record('2026-11-16', [bill({ is_active: 0 })])).toEqual([])
    expect(record('2026-11-16', [bill({ due_date: '2026-12-15' })])).toEqual([])
    expect(record('2026-11-16', [bill({ autopay: true, is_active: true })])).toHaveLength(1)
  })

  it("is last month's date after the month turns, while the charge window lasts", () => {
    // Due on the 31st: 30 November in November. Nobody read the bills that day.
    const late = bill({ due_date: '2026-01-31' })
    const november = expect.objectContaining({ occurrence: '2026-11-30', paid_date: '2026-11-30' })
    expect(record('2026-12-01', [late])).toEqual([november])
    expect(record('2026-12-10', [late])).toEqual([november])
    expect(record('2026-12-11', [late])).toEqual([])
    // Paid in its month, or filed under a later date (Mark paid on 2 December files under 31
    // December), it is paid.
    expect(
      record('2026-12-01', [bill({ due_date: '2026-01-31', last_paid_date: '2026-11-29' })])
    ).toEqual([])
    expect(record('2026-12-02', [late], [{ bill_id: 1, occurrence: '2026-12-31' }])).toEqual([])
    // A first due date still ahead: nothing.
    expect(record('2026-12-01', [bill({ due_date: '2026-12-31' })])).toEqual([])
  })

  it("files a yearly bill's payment under its anniversary", () => {
    const yearly = bill({ frequency: 'yearly', due_date: '2025-11-10' })
    expect(record('2026-11-12', [yearly])).toEqual([
      expect.objectContaining({ occurrence: '2026-11-10', paid_date: '2026-11-10' }),
    ])
    expect(record('2026-12-11', [yearly])).toEqual([])
  })
})

describe('autopay switches', () => {
  it('reads 1 and true as on, and a paused bill as off', () => {
    expect(autopayOn({ autopay: 1, is_active: 1 })).toBe(true)
    expect(autopayOn({ autopay: true })).toBe(true)
    expect(autopayOn({ autopay: 1, is_active: false })).toBe(false)
    expect(autopayOn({ autopay: null, is_active: 1 })).toBe(false)
  })

  it("starts a bill from before autopay recorded on the day before today's", () => {
    expect(autopayStart('2026-03-01')).toBe('2026-02-28')
  })
})
