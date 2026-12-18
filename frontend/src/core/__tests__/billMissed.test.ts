/**
 * Missed payments (shared/billMissed.ts), the rule both runtimes answer on every listed bill: the
 * grace for each period, the import-lag check both ways, a profile that doesn't import, paused
 * bills, a date that has a payment, and how misses are counted. Invented bills throughout.
 */
import { describe, expect, it } from 'vitest'
import { graceDays, missedPayment } from '../../../../shared/billMissed'
import { datesOnOrBefore, paidDateFor } from '../../../../shared/billSchedule'
import type { MissedBill, MissedPaymentRow } from '../../../../shared/billMissed'

function bill(fields: Partial<MissedBill> = {}): MissedBill {
  return {
    frequency: 'monthly',
    due_date: '2026-01-10',
    last_paid_date: null,
    is_active: 1,
    created_at: '2026-01-01 09:00:00',
    ...fields,
  }
}

const missed = (
  today: string,
  fields: Partial<MissedBill> = {},
  payments: MissedPaymentRow[] = [],
  importedThrough: string | null = null
) => missedPayment({ bill: bill(fields), payments, today, importedThrough })

describe('the grace before a date counts as missed', () => {
  it('is 1 day daily, 3 weekly and biweekly, 5 monthly, 10 yearly, and 5 for any other', () => {
    expect(graceDays({ frequency: 'daily' })).toBe(1)
    expect(graceDays({ frequency: 'weekly' })).toBe(3)
    expect(graceDays({ frequency: 'biweekly' })).toBe(3)
    expect(graceDays({ frequency: 'monthly' })).toBe(5)
    expect(graceDays({ frequency: 'yearly' })).toBe(10)
    expect(graceDays({ frequency: 'quarterly' })).toBe(5)
    expect(graceDays({})).toBe(5)
  })

  it('runs out the day after date plus grace, for each period', () => {
    // Monthly, due 10 Nov: 15 Nov is still in the grace, 16 Nov is missed.
    const november = { due_date: '2026-11-10' }
    expect(missed('2026-11-15', november)).toBeNull()
    expect(missed('2026-11-16', november)).toMatchObject({
      state: 'missed',
      occurrence: '2026-11-10',
    })
    // Weekly from Monday 2 Nov: 16 Nov + 3 = 19 Nov in grace, 20 Nov missed.
    const weekly = { frequency: 'weekly', due_date: '2026-11-02' }
    expect(missed('2026-11-19', weekly)).toMatchObject({ occurrence: '2026-11-09' })
    expect(missed('2026-11-20', weekly)).toMatchObject({ occurrence: '2026-11-16' })
    // Biweekly from 2 Nov: 16 Nov + 3.
    const biweekly = { frequency: 'biweekly', due_date: '2026-11-02' }
    expect(missed('2026-11-19', biweekly)).toMatchObject({ occurrence: '2026-11-02' })
    expect(missed('2026-11-20', biweekly)).toMatchObject({ occurrence: '2026-11-16' })
    // Yearly on 10 Jan: 20 Jan in grace, 21 Jan missed.
    const yearly = { frequency: 'yearly', due_date: '2026-01-10' }
    expect(missed('2027-01-20', yearly)).toMatchObject({ occurrence: '2026-01-10' })
    expect(missed('2027-01-21', yearly)).toMatchObject({ occurrence: '2027-01-10' })
    // Daily: yesterday's is in the grace, the day before is missed.
    const daily = { frequency: 'daily', due_date: '2026-11-01' }
    expect(missed('2026-11-20', daily)).toMatchObject({ occurrence: '2026-11-18' })
  })

  it('is none before the first due date', () => {
    expect(missed('2026-01-14')).toBeNull()
    expect(missed('2026-01-16')).toMatchObject({ occurrence: '2026-01-10' })
    expect(missed('2025-12-31', { due_date: '2026-01-10' })).toBeNull()
  })
})

describe('a payment on the date', () => {
  it('means no miss, and a later date paid covers an older gap', () => {
    const paid = [{ occurrence: '2026-11-10', kind: 'matched', paid_date: '2026-11-11' }]
    expect(missed('2026-11-20', {}, paid)).toBeNull()
    // October unpaid, but November paid: no question about October.
    expect(missed('2026-11-05', {}, paid)).toBeNull()
    // A payment of an older date does not pay this one.
    const october = [{ occurrence: '2026-10-10', kind: 'outside', paid_date: '2026-10-10' }]
    expect(missed('2026-11-20', {}, october)).toMatchObject({
      state: 'missed',
      occurrence: '2026-11-10',
      since: '2026-10-10',
    })
  })
})

describe("the bill's paid date", () => {
  it('pays the date it covers with no payment row, as an older client recorded it', () => {
    expect(missed('2026-11-20', { last_paid_date: '2026-11-11' })).toBeNull()
    expect(missed('2026-11-20', { last_paid_date: '2026-10-10' })).toMatchObject({
      state: 'missed',
      occurrence: '2026-11-10',
      misses: 1,
    })
  })
})

describe('the import has to catch up', () => {
  it('waits while the import is short of the date plus two days', () => {
    expect(missed('2026-11-20', {}, [], '2026-11-11')).toEqual({
      state: 'waiting',
      occurrence: '2026-11-10',
      misses: 0,
      since: null,
      imports: true,
    })
    // On the day after the date already, instead of overdue.
    const november = { due_date: '2026-11-10' }
    expect(missed('2026-11-11', november, [], '2026-11-09')).toMatchObject({ state: 'waiting' })
    // Not before the date, and not on it.
    expect(missed('2026-11-10', november, [], '2026-11-01')).toBeNull()
  })

  it('counts it missed once the import reaches two days past the date', () => {
    expect(missed('2026-11-20', {}, [], '2026-11-12')).toMatchObject({
      state: 'missed',
      occurrence: '2026-11-10',
    })
    // Before the grace runs out, an import past the date only stops the waiting.
    expect(missed('2026-11-14', { due_date: '2026-11-10' }, [], '2026-11-13')).toBeNull()
  })

  it('misses on the grace alone when the profile does not import', () => {
    expect(missed('2026-11-16', {}, [], null)).toMatchObject({ state: 'missed' })
    expect(missed('2026-11-12', { due_date: '2026-11-10' }, [], null)).toBeNull()
  })

  it('asks about an older missed date while the newest one waits for the import', () => {
    // October's date is past grace and the import reached it; November's has not been reached.
    expect(missed('2026-11-11', {}, [], '2026-10-30')).toMatchObject({
      state: 'missed',
      occurrence: '2026-10-10',
    })
  })
})

describe('a paused bill', () => {
  it('is never missed, nor waiting', () => {
    expect(missed('2026-11-20', { is_active: 0 })).toBeNull()
    expect(missed('2026-11-20', { is_active: false })).toBeNull()
    expect(missed('2026-11-11', { is_active: 0 }, [], '2026-11-01')).toBeNull()
    expect(missed('2026-11-20', { is_active: 1 })).not.toBeNull()
  })
})

describe('misses', () => {
  it('is 1 for a first miss, 2 when the date before was not paid either', () => {
    expect(missed('2026-11-20')?.misses).toBe(2)
    expect(missed('2026-11-20', { created_at: '2026-10-20T08:00:00Z' })?.misses).toBe(1)
    const october = [{ occurrence: '2026-10-10', kind: 'matched', paid_date: '2026-10-10' }]
    expect(missed('2026-11-20', {}, october)?.misses).toBe(1)
  })

  it('counts a date answered by hand after its grace, never a charge the import brought', () => {
    const answered = (kind: string, created: string) => [
      { occurrence: '2026-10-10', kind, paid_date: '2026-10-10', created_at: created },
      { occurrence: '2026-09-10', kind: 'matched', paid_date: '2026-09-10' },
    ]
    expect(missed('2026-11-20', {}, answered('outside', '2026-10-18 10:00:00'))?.misses).toBe(2)
    expect(missed('2026-11-20', {}, answered('recorded', '2026-10-18'))?.misses).toBe(2)
    // In time: paid outside the app before the grace ran out.
    expect(missed('2026-11-20', {}, answered('outside', '2026-10-15'))?.misses).toBe(1)
    // Linked charges are the bank's: paid.
    expect(missed('2026-11-20', {}, answered('confirmed', '2026-10-18'))?.misses).toBe(1)
  })
})

describe("the bill's dates gone by", () => {
  it('are listed latest first, none before the first due date', () => {
    expect(datesOnOrBefore(bill({ due_date: '2026-08-31' }), '2026-12-15', 5)).toEqual([
      '2026-11-30',
      '2026-10-31',
      '2026-09-30',
      '2026-08-31',
    ])
    expect(datesOnOrBefore(bill({ due_date: '2026-08-31' }), '2026-11-30', 1)).toEqual([
      '2026-11-30',
    ])
    expect(datesOnOrBefore(bill({ frequency: 'yearly' }), '2028-01-09', 3)).toEqual([
      '2027-01-10',
      '2026-01-10',
    ])
  })
})

describe('review: a late charge, a stale import, autopay and the paid date', () => {
  it("a late charge's paid day stops at the end of its own date's month", () => {
    // Due the 25th: the 2 Dec charge pays 25 Nov, and counts as paid on 30 Nov.
    expect(paidDateFor(bill(), '2026-11-25', '2026-12-02', '2026-12-03')).toBe('2026-11-30')
    // A charge within the month keeps its day, and an early one still moves to the period's start.
    expect(paidDateFor(bill(), '2026-11-25', '2026-11-27', '2026-12-03')).toBe('2026-11-27')
    expect(paidDateFor(bill(), '2026-12-01', '2026-11-29', '2026-12-03')).toBe('2026-12-01')
  })

  it("reads the bill's paid date only when no payment row carries it", () => {
    // A row for 25 Nov paid 2 Dec (made before the cap): December is not paid by it.
    const late = [{ occurrence: '2026-11-25', kind: 'confirmed', paid_date: '2026-12-02' }]
    expect(
      missed('2027-01-01', { due_date: '2026-11-25', last_paid_date: '2026-12-02' }, late)
    ).toMatchObject({ state: 'missed', occurrence: '2026-12-25' })
  })

  it('stops waiting for an import more than a period and its grace old', () => {
    // Due 10 Nov; the last import 3 Oct: 3 Oct + 31 + 5 = 8 Nov, gone by on 20 Nov.
    expect(missed('2026-11-20', { due_date: '2026-11-10' }, [], '2026-10-03')).toMatchObject({
      state: 'missed',
      imports: true,
    })
    // An import 2 weeks old still waits.
    expect(missed('2026-11-20', { due_date: '2026-11-10' }, [], '2026-11-06')).toMatchObject({
      state: 'waiting',
    })
  })

  it('asks nothing of a date autopay left alone, on or before autopay_through', () => {
    const autopay = { due_date: '2026-11-10', autopay: 1, autopay_through: '2026-11-19' }
    expect(missed('2026-11-20', autopay)).toBeNull()
    // With autopay off the date is asked.
    expect(missed('2026-11-20', { ...autopay, autopay: 0 })).toMatchObject({ state: 'missed' })
    // A later date autopay did not record is asked.
    expect(missed('2026-12-20', autopay)).toMatchObject({ occurrence: '2026-12-10' })
  })
})

describe('a bill paused and resumed', () => {
  it('asks nothing of a date that went by while it was paused, nor counts it as a miss', () => {
    // Resumed on 12 Nov: 10 Nov went by while it was paused.
    const resumed = { due_date: '2026-10-10', resumed_on: '2026-11-12' }
    expect(missed('2026-11-20', resumed)).toBeNull()
    expect(missed('2026-11-20', { due_date: '2026-10-10' })).toMatchObject({ misses: 2 })
    // 10 Dec is asked, and is its first miss since the resume.
    expect(missed('2026-12-20', resumed)).toMatchObject({
      state: 'missed',
      occurrence: '2026-12-10',
      misses: 1,
    })
    // A date due on the day it was resumed is asked: the bill starts from that day.
    expect(
      missed('2026-11-20', { due_date: '2026-10-10', resumed_on: '2026-11-10' })
    ).toMatchObject({ occurrence: '2026-11-10' })
  })
})

describe('a bill whose due day moved', () => {
  it("counts a date paid when a payment's day covers it, though the payment is filed under the old day", () => {
    // Due the 1st, paid on the 3rd for 1 Nov and 1 Dec; then moved to the 3rd.
    const movedBill = { due_date: '2026-01-03', last_paid_date: '2026-12-03' }
    const paid = [
      {
        occurrence: '2026-11-01',
        kind: 'matched',
        paid_date: '2026-11-03',
        created_at: '2026-11-03',
      },
      {
        occurrence: '2026-12-01',
        kind: 'matched',
        paid_date: '2026-12-03',
        created_at: '2026-12-03',
      },
    ]
    expect(missed('2026-12-18', movedBill, paid, '2026-12-17')).toBeNull()
    // January's 3rd is a new question, and its first miss: December's is paid.
    expect(missed('2027-01-10', movedBill, paid, '2027-01-09')).toMatchObject({
      state: 'missed',
      occurrence: '2027-01-03',
      misses: 1,
    })
  })

  it('still lets a late link pay only its own period', () => {
    // Filed under 25 Nov, paid 2 Dec before paid days were capped: December stays open.
    const late = [{ occurrence: '2026-11-25', kind: 'confirmed', paid_date: '2026-12-02' }]
    expect(missed('2027-01-01', { due_date: '2026-11-25' }, late)).toMatchObject({
      state: 'missed',
      occurrence: '2026-12-25',
    })
  })
})
