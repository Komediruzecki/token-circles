/**
 * A loan's payment as the bank takes it (shared/loanPayments.ts): the bank's amount and day against
 * the schedule's, Paid this month, "Use the 10th", and where a new loan payment's dates start.
 * Invented amounts.
 */
import { describe, expect, it } from 'vitest'
import { billDay, occurrenceNear } from '../../../../shared/billSchedule'
import {
  bankAmountOf,
  bankDayFrom,
  bankDayOf,
  checkAgainstSchedule,
  dayOrdinal,
  firstDueDate,
  paidThisMonth,
  paymentBillOf,
  startDateOnDay,
} from '../../../../shared/loanPayments'
import type { LoanPaymentRow } from '../../../../shared/loanPayments'

function payment(fields: Partial<LoanPaymentRow> = {}): LoanPaymentRow {
  return {
    occurrence: '2027-01-10',
    paid_date: '2027-01-10',
    amount: 640,
    kind: 'confirmed',
    transaction_id: 1,
    ...fields,
  }
}

describe('the bank against the schedule: amounts', () => {
  const amounts = (bank: number, schedule: number) =>
    checkAgainstSchedule({ amount: bank, day: 10 }, { amount: schedule, startDate: '2026-11-10' })

  it('differ when they are more than 1% of the schedule apart', () => {
    // 6.40 apart on 646.40 is 0.99%; on 640.00 against 633.60 it is 1.01%.
    expect(amounts(640, 646.4).amountDiffers).toBe(false)
    expect(amounts(640, 633.6).amountDiffers).toBe(true)
    expect(amounts(640, 646.47).amountDiffers).toBe(true)
    expect(amounts(653, 646.4).amountDiffers).toBe(true)
  })

  it('do not differ at exactly 1%, nor when they are the same', () => {
    expect(amounts(1010, 1000).amountDiffers).toBe(false)
    expect(amounts(990, 1000).amountDiffers).toBe(false)
    expect(amounts(1010.01, 1000).amountDiffers).toBe(true)
    expect(amounts(640, 640).amountDiffers).toBe(false)
  })

  it('are not compared once the loan is repaid, or without a bank amount', () => {
    expect(amounts(640, 0).amountDiffers).toBe(false)
    expect(amounts(0, 646.4).amountDiffers).toBe(false)
  })
})

describe('the bank against the schedule: days', () => {
  const days = (bank: number | null, start: string | null) =>
    checkAgainstSchedule({ amount: 640, day: bank }, { amount: 640, startDate: start })

  it("differ when the bank's day is not the schedule's first payment's day", () => {
    expect(days(10, '2026-11-06')).toMatchObject({ dayDiffers: true, bankDay: 10, scheduleDay: 6 })
    expect(days(6, '2026-11-06').dayDiffers).toBe(false)
  })

  it('are not compared when either day is unknown', () => {
    expect(days(null, '2026-11-06').dayDiffers).toBe(false)
    expect(days(10, '').dayDiffers).toBe(false)
    expect(days(10, null).dayDiffers).toBe(false)
  })
})

describe("the bank's amount and day", () => {
  const bill = { id: 3, amount: 640, due_date: '2026-11-10', day_of_month: 10 }

  it('is what the latest linked charge took, else the bill amount', () => {
    expect(bankAmountOf(bill, [])).toBe(640)
    expect(
      bankAmountOf(bill, [
        payment({ occurrence: '2026-12-10', amount: 641.2 }),
        payment({ occurrence: '2027-01-10', amount: 645 }),
        payment({ occurrence: '2027-02-10', amount: 650, transaction_id: null, kind: 'outside' }),
      ])
    ).toBe(645)
  })

  it("is the due date's day, as the bill's schedule reads it (billSchedule.ts billDay)", () => {
    // The Bills dialog edits the due date and never sends a day of the month, and an older local
    // bill carries the 1st: the due date decides.
    expect(bankDayOf({ due_date: '2026-11-10', day_of_month: 1 })).toBe(10)
    expect(bankDayOf({ due_date: '2026-11-10', day_of_month: 6 })).toBe(10)
    expect(bankDayOf({ due_date: '2026-11-28', day_of_month: 31 })).toBe(28)
    expect(bankDayOf({ due_date: '2026-11-28', day_of_month: null })).toBe(28)
  })

  it('keeps the day of the month only where a short month clamped the due date', () => {
    expect(bankDayOf({ due_date: '2027-02-28', day_of_month: 31 })).toBe(31)
    expect(bankDayOf({ due_date: '2026-11-30', day_of_month: 31 })).toBe(31)
    expect(bankDayOf({ due_date: '2026-11-30', day_of_month: 30 })).toBe(30)
    expect(bankDayOf({ due_date: '2027-02-28', day_of_month: 10 })).toBe(28)
    expect(bankDayOf({ due_date: null, day_of_month: 12 })).toBe(12)
    expect(bankDayOf({ due_date: null, day_of_month: null })).toBeNull()
  })
})

describe('Paid this month', () => {
  it('is the payment covering a date in this month', () => {
    const january = payment({ occurrence: '2027-01-10', paid_date: '2027-01-09' })
    expect(paidThisMonth([payment({ occurrence: '2026-12-10' }), january], '2027-01-20')).toBe(
      january
    )
  })

  it("is nothing until this month's payment is seen", () => {
    expect(paidThisMonth([payment({ occurrence: '2026-12-10' })], '2027-01-20')).toBeNull()
    expect(paidThisMonth([], '2027-01-20')).toBeNull()
  })
})

describe('Use the 10th', () => {
  it("moves only the day of the first payment's date", () => {
    expect(startDateOnDay('2026-11-06', 10)).toBe('2026-11-10')
    expect(startDateOnDay('2026-11-06', 1)).toBe('2026-11-01')
  })

  it("lands on the month's last day when it is shorter", () => {
    expect(startDateOnDay('2027-02-06', 31)).toBe('2027-02-28')
    expect(startDateOnDay('2026-11-06', 31)).toBe('2026-11-30')
  })

  it('answers nothing for a date or day it cannot read', () => {
    expect(startDateOnDay('soon', 10)).toBe('')
    expect(startDateOnDay('2026-11-06', 0)).toBe('')
  })
})

describe("a new loan payment's first due date", () => {
  it("is the payment's day nearest the earliest charge", () => {
    expect(firstDueDate('2026-10-09', 10)).toBe('2026-10-10')
    expect(firstDueDate('2026-10-03', 28)).toBe('2026-09-28')
    expect(firstDueDate('2026-10-29', 2)).toBe('2026-11-02')
  })

  it('lets every charge from the earliest on fall near one of its dates', () => {
    const bill = { frequency: 'monthly', due_date: firstDueDate('2026-10-03', 28) }
    expect(occurrenceNear(bill, '2026-10-03')).toBe('2026-09-28')
    // The earliest charge's own date as the first due date would make the 3rd the bill's day,
    // where the bank takes it on the 28th.
    expect(billDay({ frequency: 'monthly', due_date: '2026-10-03' })).toBe(3)
    expect(billDay(bill)).toBe(28)
    expect(occurrenceNear(bill, '2026-11-27')).toBe('2026-11-28')
  })
})

describe("a new loan payment's first due date, for a day some months lack", () => {
  it('is in a month that has the day, so the 31st stays the 31st', () => {
    // Nearest the 2 March charge is 28 February, which would make the 28th the bill's day.
    expect(firstDueDate('2026-03-02', 31)).toBe('2026-01-31')
    expect(firstDueDate('2026-10-03', 31)).toBe('2026-08-31')
    expect(firstDueDate('2027-03-01', 29)).toBe('2027-01-29')
    expect(firstDueDate('2026-12-30', 31)).toBe('2026-12-31')
  })

  it("keeps the bank's day and places the charges a short month moved", () => {
    const bill = {
      frequency: 'monthly',
      due_date: firstDueDate('2026-03-02', 31),
      day_of_month: 31,
    }
    expect(bankDayOf(bill)).toBe(31)
    expect(billDay(bill)).toBe(31)
    expect(occurrenceNear(bill, '2026-03-02')).toBe('2026-02-28')
    expect(occurrenceNear(bill, '2026-03-31')).toBe('2026-03-31')
  })
})

describe('the bill that pays a loan', () => {
  it('is an active one naming the loan, the lowest id first', () => {
    const bills = [
      { id: 5, amount: 1, loan_id: 2, is_active: 0 },
      { id: 7, amount: 1, loan_id: 2, is_active: 1 },
      { id: 6, amount: 1, loan_id: 2, is_active: 1 },
      { id: 4, amount: 1, loan_id: null },
    ]
    expect(paymentBillOf(bills, 2)?.id).toBe(6)
    expect(paymentBillOf(bills, 3)).toBeNull()
  })
})

describe('ordinals', () => {
  it('reads as people write a day of the month', () => {
    expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 31].map(dayOrdinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '10th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '31st',
    ])
  })
})

describe("the bank's day, from the payments it took", () => {
  // A mortgage due the 1st that the bank charges on the 3rd: converting it kept the bill's day.
  const mortgage = { due_date: '2026-01-01', day_of_month: 1 }

  it('is the day most linked charges were paid on', () => {
    expect(
      bankDayFrom(mortgage, [
        payment({ occurrence: '2026-10-01', paid_date: '2026-10-03' }),
        payment({ occurrence: '2026-11-01', paid_date: '2026-11-03' }),
        payment({ occurrence: '2026-12-01', paid_date: '2026-12-02' }),
      ])
    ).toBe(3)
  })

  it("is the bill's day with no linked charge: a payment made outside the app has no bank day", () => {
    expect(bankDayFrom(mortgage, [])).toBe(1)
    expect(
      bankDayFrom(mortgage, [
        payment({
          occurrence: '2026-12-01',
          paid_date: '2026-12-18',
          transaction_id: null,
          kind: 'outside',
        }),
      ])
    ).toBe(1)
  })
})
