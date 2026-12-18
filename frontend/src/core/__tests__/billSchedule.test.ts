/**
 * When a bill is paid up and when it falls due next (shared/billSchedule.ts), the one rule the
 * Bills page, its calendar, the Dashboard, GET /api/bills/upcoming and mark-paid use in both
 * runtimes.
 */
import { describe, expect, it } from 'vitest'
import {
  billDay,
  chargeWindow,
  comingUp,
  daysFrom,
  dueWithin,
  isPaidUp,
  nextDueDate,
  occurrenceOf,
  openOccurrence,
  paidDateFor,
  paidFrom,
  periodBegun,
} from '../../../../shared/billSchedule'
import { addCalendarMonths, addDays } from '../../../../shared/calendarMonths'

describe("a bill's day of the month", () => {
  it('is its due date’s day', () => {
    expect(billDay({ due_date: '2026-10-15', day_of_month: 1 })).toBe(15)
  })

  it('is the day of the month only when there is no due date the calendar can read', () => {
    expect(billDay({ due_date: null, day_of_month: 31 })).toBe(31)
    expect(billDay({ due_date: '15/10/2026', day_of_month: '9' })).toBe(9)
    expect(billDay({ due_date: null, day_of_month: null })).toBe(1)
    expect(billDay({ due_date: null, day_of_month: 40 })).toBe(1)
  })
})

describe('the period a payment settles', () => {
  it('is the month, the year, or the date a weekly or biweekly bill last fell due', () => {
    expect(paidFrom({ frequency: 'monthly' }, '2026-10-08')).toBe('2026-10-01')
    // A yearly bill's year opens 30 days before its anniversary: 1 January, with no due date.
    expect(paidFrom({ frequency: 'yearly' }, '2026-10-08')).toBe('2025-12-02')
    // Mondays from 7 September: on Thursday 8 October, the Monday before; on a Monday, that day.
    const mondays = { frequency: 'weekly', due_date: '2026-09-07' }
    expect(paidFrom(mondays, '2026-10-08')).toBe('2026-10-05')
    expect(paidFrom(mondays, '2026-10-12')).toBe('2026-10-12')
    expect(paidFrom({ ...mondays, frequency: 'biweekly' }, '2026-10-08')).toBe('2026-10-05')
    expect(paidFrom({ ...mondays, frequency: 'biweekly' }, '2026-10-18')).toBe('2026-10-05')
    // A frequency no screen offers is read as monthly, as the next due date reads it.
    expect(paidFrom({ frequency: 'quarterly' }, '2026-10-08')).toBe('2026-10-01')
    expect(paidFrom({ frequency: null }, '2026-10-08')).toBe('2026-10-01')
  })

  it('pays a bill up with a payment on or after its start', () => {
    expect(isPaidUp({ frequency: 'monthly', last_paid_date: '2026-10-01' }, '2026-10-31')).toBe(
      true
    )
    expect(isPaidUp({ frequency: 'monthly', last_paid_date: '2026-09-30' }, '2026-10-01')).toBe(
      false
    )
    expect(isPaidUp({ frequency: 'monthly', last_paid_date: null }, '2026-10-01')).toBe(false)
    // A payment stamped with a time still counts by its date.
    expect(
      isPaidUp({ frequency: 'monthly', last_paid_date: '2026-10-02T09:00:00Z' }, '2026-10-05')
    ).toBe(true)
  })

  it('is due again a week after a weekly payment, not a day later', () => {
    const bill = { frequency: 'weekly', last_paid_date: '2026-10-01' }
    expect(isPaidUp(bill, '2026-10-07')).toBe(true)
    expect(isPaidUp(bill, '2026-10-08')).toBe(false)
  })
})

describe('the next due date of a monthly bill', () => {
  const rent = { frequency: 'monthly', due_date: '2026-09-15' }

  it('is this month’s while it is not paid, overdue once the day has passed', () => {
    expect(nextDueDate(rent, '2026-10-08')).toBe('2026-10-15')
    expect(nextDueDate(rent, '2026-10-15')).toBe('2026-10-15')
    expect(nextDueDate(rent, '2026-10-20')).toBe('2026-10-15')
  })

  it('moves to next month once it is paid', () => {
    expect(nextDueDate({ ...rent, last_paid_date: '2026-10-02' }, '2026-10-08')).toBe('2026-11-15')
    expect(nextDueDate({ ...rent, last_paid_date: '2026-10-16' }, '2026-10-20')).toBe('2026-11-15')
  })

  it('falls on the last day of a shorter month, and on its own day again after', () => {
    const end = { frequency: 'monthly', due_date: '2027-01-31' }
    expect(nextDueDate({ ...end, last_paid_date: '2027-01-31' }, '2027-02-01')).toBe('2027-02-28')
    expect(nextDueDate({ ...end, last_paid_date: '2027-02-28' }, '2027-03-01')).toBe('2027-03-31')
    expect(nextDueDate(end, '2028-02-10')).toBe('2028-02-29')
  })

  it('is never before its first due date', () => {
    expect(nextDueDate({ frequency: 'monthly', due_date: '2026-12-05' }, '2026-10-08')).toBe(
      '2026-12-05'
    )
  })

  it('goes by the day of the month when there is no due date', () => {
    expect(nextDueDate({ frequency: 'monthly', day_of_month: 31 }, '2026-11-02')).toBe('2026-11-30')
  })

  it('is read as monthly for a frequency no screen offers', () => {
    expect(nextDueDate({ frequency: 'quarterly', due_date: '2026-01-20' }, '2026-10-08')).toBe(
      '2026-10-20'
    )
  })
})

describe('the next due date of a yearly bill', () => {
  const insurance = { frequency: 'yearly', due_date: '2025-03-15' }

  it('is this year’s while it is not paid, and next year’s once it is', () => {
    expect(nextDueDate(insurance, '2026-02-20')).toBe('2026-03-15')
    expect(nextDueDate(insurance, '2026-10-08')).toBe('2026-03-15')
    expect(nextDueDate({ ...insurance, last_paid_date: '2026-03-14' }, '2026-10-08')).toBe(
      '2027-03-15'
    )
  })

  it('falls on 28 February in a year without the 29th', () => {
    expect(nextDueDate({ frequency: 'yearly', due_date: '2024-02-29' }, '2027-02-01')).toBe(
      '2027-02-28'
    )
  })
})

// A yearly bill's year runs from one anniversary to the next, and opens 30 days before each one,
// the window a renewal can come early in. Its year was the calendar year: a payment stopped
// counting on 1 January, the bill read unpaid again, and Mark paid took a second year.
describe('a yearly bill, paid for its year', () => {
  // The row from the audit: added from the scan with a date worked out for a monthly guess, 25 days
  // out, and marked paid on 17 December.
  const renewal = { frequency: 'yearly', due_date: '2027-01-11' }
  const paid = { ...renewal, last_paid_date: '2026-12-17' }

  it('reads due in 25 days, and once paid stays paid past 1 January until the next year opens', () => {
    expect(nextDueDate(renewal, '2026-12-17')).toBe('2027-01-11')
    expect(isPaidUp(renewal, '2026-12-17')).toBe(false)
    // Paid on 17 December: on 2 January it read unpaid and due in 9 days, with Mark paid offered
    // again, and on 12 January one day overdue.
    for (const today of ['2026-12-17', '2027-01-02', '2027-01-12', '2027-12-11']) {
      expect(isPaidUp(paid, today)).toBe(true)
      expect(nextDueDate(paid, today)).toBe('2028-01-11')
    }
    // The next year opens 30 days before its anniversary.
    expect(isPaidUp(paid, '2027-12-12')).toBe(false)
    expect(nextDueDate(paid, '2027-12-12')).toBe('2028-01-11')
  })

  it('stays paid until the same day next year when paid on its anniversary', () => {
    const insurance = { frequency: 'yearly', due_date: '2025-11-20', last_paid_date: '2026-11-20' }
    for (const today of ['2026-11-20', '2027-01-02', '2027-10-20']) {
      expect(isPaidUp(insurance, today)).toBe(true)
      expect(nextDueDate(insurance, today)).toBe('2027-11-20')
    }
    expect(isPaidUp(insurance, '2027-10-21')).toBe(false)
  })

  it('counts a payment up to 30 days early for the anniversary ahead, and an earlier one for the last', () => {
    const domain = { frequency: 'yearly', due_date: '2026-01-06' }
    expect(nextDueDate({ ...domain, last_paid_date: '2026-12-07' }, '2026-12-17')).toBe(
      '2028-01-06'
    )
    // 31 days early it pays the year still open that day, the one of last January's anniversary,
    // so the anniversary ahead falls due once its own year opens the next day.
    const early = { ...domain, last_paid_date: '2026-12-06' }
    expect(isPaidUp(early, '2026-12-06')).toBe(true)
    expect(nextDueDate(early, '2026-12-06')).toBe('2027-01-06')
    expect(isPaidUp(early, '2026-12-07')).toBe(false)
    expect(nextDueDate(early, '2026-12-17')).toBe('2027-01-06')
  })

  it('counts a late payment for the anniversary it followed, into the new year', () => {
    const late = { frequency: 'yearly', due_date: '2025-09-20', last_paid_date: '2026-10-15' }
    for (const today of ['2026-12-17', '2027-01-04']) {
      expect(isPaidUp(late, today)).toBe(true)
      expect(nextDueDate(late, today)).toBe('2027-09-20')
    }
  })

  it('takes payments for a year from 30 days before its anniversary', () => {
    expect(paidFrom(renewal, '2026-12-17')).toBe('2026-12-12')
    expect(paidFrom(renewal, '2027-01-12')).toBe('2026-12-12')
    expect(paidFrom(renewal, '2027-12-11')).toBe('2026-12-12')
    expect(paidFrom(renewal, '2027-12-12')).toBe('2027-12-12')
  })

  it('stays overdue for an unpaid year until the next one opens', () => {
    const unpaid = { frequency: 'yearly', due_date: '2025-03-15' }
    expect(nextDueDate(unpaid, '2025-12-31')).toBe('2025-03-15')
    expect(nextDueDate(unpaid, '2026-01-02')).toBe('2025-03-15')
    expect(nextDueDate(unpaid, '2026-02-12')).toBe('2025-03-15')
    expect(nextDueDate(unpaid, '2026-02-13')).toBe('2026-03-15')
  })

  it('pays the first anniversary with a payment up to 30 days before it, and no date with one before that', () => {
    // Added from the scan: the renewal charge a month ago, its next one a year after that.
    const found = { frequency: 'yearly', due_date: '2027-11-16' }
    expect(nextDueDate(found, '2026-12-17')).toBe('2027-11-16')
    expect(isPaidUp(found, '2026-12-17')).toBe(false)
    // Marked paid now, it is paid until its first date, which is then due again.
    const marked = { ...found, last_paid_date: '2026-12-17' }
    expect(isPaidUp(marked, '2026-12-17')).toBe(true)
    expect(nextDueDate(marked, '2026-12-17')).toBe('2027-11-16')
    expect(isPaidUp(marked, '2027-10-17')).toBe(false)
    expect(nextDueDate(marked, '2027-10-17')).toBe('2027-11-16')
    // Paid within 30 days of the first date, the payment is for that date, the year through.
    const onTime = { ...found, last_paid_date: '2027-10-20' }
    for (const today of ['2027-11-16', '2028-01-05']) {
      expect(isPaidUp(onTime, today)).toBe(true)
      expect(nextDueDate(onTime, today)).toBe('2028-11-16')
    }
  })

  it('falls due on 28 February in a year without the 29th, and on the 29th again after', () => {
    const leap = { frequency: 'yearly', due_date: '2024-02-29', last_paid_date: '2027-02-28' }
    for (const today of ['2027-03-01', '2028-01-15']) {
      expect(isPaidUp(leap, today)).toBe(true)
      expect(nextDueDate(leap, today)).toBe('2028-02-29')
    }
  })
})

describe('the next due date of a weekly or biweekly bill', () => {
  it('is its first due date until that has passed', () => {
    expect(nextDueDate({ frequency: 'weekly', due_date: '2026-10-12' }, '2026-10-08')).toBe(
      '2026-10-12'
    )
  })

  it('is its latest date on or before today while it has never been paid', () => {
    const gym = { frequency: 'weekly', due_date: '2026-10-01' }
    expect(nextDueDate(gym, '2026-10-08')).toBe('2026-10-08')
    expect(nextDueDate(gym, '2026-10-10')).toBe('2026-10-08')
    expect(nextDueDate({ frequency: 'biweekly', due_date: '2026-09-01' }, '2026-10-08')).toBe(
      '2026-09-29'
    )
  })

  // Its dates are its first due date plus whole weeks, whenever it is paid. It was due a week after
  // the payment, so a Monday bill paid on a Wednesday became a Wednesday bill, and a payment two
  // days late still counted on the next Monday, which then could not be paid.
  it('is the date after the one the payment paid, on its own weekday', () => {
    const cleaner = { frequency: 'weekly', due_date: '2026-10-05', last_paid_date: '2026-10-07' }
    expect(nextDueDate(cleaner, '2026-10-08')).toBe('2026-10-12')
    expect(isPaidUp(cleaner, '2026-10-11')).toBe(true)
    expect(nextDueDate(cleaner, '2026-10-12')).toBe('2026-10-12')
    expect(isPaidUp(cleaner, '2026-10-12')).toBe(false)
    expect(nextDueDate(cleaner, '2026-10-14')).toBe('2026-10-12')

    const gym = { frequency: 'weekly', due_date: '2026-10-01', last_paid_date: '2026-10-09' }
    expect(nextDueDate(gym, '2026-10-10')).toBe('2026-10-15')
    expect(nextDueDate(gym, '2026-10-20')).toBe('2026-10-15')
    expect(
      nextDueDate(
        { frequency: 'biweekly', due_date: '2026-10-01', last_paid_date: '2026-10-04' },
        '2026-10-10'
      )
    ).toBe('2026-10-15')
    expect(
      nextDueDate(
        { frequency: 'biweekly', due_date: '2026-10-01', last_paid_date: '2026-10-01' },
        '2026-10-08'
      )
    ).toBe('2026-10-15')
  })
})

describe('a payment made before a weekly bill first falls due', () => {
  // Paid two days early, it pays the first due date: paid through that week, next due a week after
  // it. It showed as paid with the first date as its next, then overdue for that date once it had
  // passed, and could be paid for it again.
  it('pays the first due date', () => {
    const cleaner = { frequency: 'weekly', due_date: '2026-10-10', last_paid_date: '2026-10-08' }
    for (const today of ['2026-10-09', '2026-10-11', '2026-10-16']) {
      expect(nextDueDate(cleaner, today)).toBe('2026-10-17')
      expect(isPaidUp(cleaner, today)).toBe(true)
    }
    expect(paidFrom(cleaner, '2026-10-11')).toBe('2026-10-03')
    expect(nextDueDate(cleaner, '2026-10-17')).toBe('2026-10-17')
    expect(isPaidUp(cleaner, '2026-10-17')).toBe(false)
  })

  it('pays nothing when it is more than a week before it, and is not taken twice', () => {
    const early = { frequency: 'weekly', due_date: '2026-10-10', last_paid_date: '2026-09-20' }
    expect(nextDueDate(early, '2026-10-11')).toBe('2026-10-10')
    expect(isPaidUp(early, '2026-10-11')).toBe(false)
    // Paid on 1 October for a bill first due on the 31st: paid up for that week, so a second tap
    // takes nothing, and its first date is still the one due.
    const autumn = { frequency: 'weekly', due_date: '2026-10-31', last_paid_date: '2026-10-01' }
    expect(isPaidUp(autumn, '2026-10-02')).toBe(true)
    expect(nextDueDate(autumn, '2026-10-02')).toBe('2026-10-31')
    expect(isPaidUp(autumn, '2026-10-09')).toBe(false)
  })
})

describe('a bill stored as daily', () => {
  // The Bills dialog offers four frequencies, but local-first stored `daily` before it checked one.
  // Read as monthly, such a bill fell due once a month, on its first date's day.
  it('falls due every day, and is paid up for the day it is paid', () => {
    const parking = { frequency: 'daily', due_date: '2026-09-12' }
    expect(nextDueDate(parking, '2026-10-08')).toBe('2026-10-08')
    expect(isPaidUp(parking, '2026-10-08')).toBe(false)

    const paid = { ...parking, last_paid_date: '2026-10-08' }
    expect(isPaidUp(paid, '2026-10-08')).toBe(true)
    expect(nextDueDate(paid, '2026-10-08')).toBe('2026-10-09')
    expect(isPaidUp(paid, '2026-10-09')).toBe(false)
    expect(nextDueDate(paid, '2026-10-09')).toBe('2026-10-09')
    expect(paidFrom(paid, '2026-10-09')).toBe('2026-10-09')
  })
})

describe('days from today', () => {
  it('counts whole days, negative when past', () => {
    expect(daysFrom('2026-10-08', '2026-10-15')).toBe(7)
    expect(daysFrom('2026-10-08', '2026-10-08')).toBe(0)
    expect(daysFrom('2026-10-08', '2026-10-05')).toBe(-3)
    expect(daysFrom('2027-02-01', '2027-03-01')).toBe(28)
  })
})

describe('the bills coming up', () => {
  const bills = [
    { name: 'Rent', frequency: 'monthly', due_date: '2026-09-25', is_active: 1 },
    { name: 'Phone', frequency: 'monthly', due_date: '2026-09-05', is_active: 1 },
    { name: 'Gym', frequency: 'monthly', due_date: '2026-09-21', is_active: 0 },
    { name: 'Power', frequency: 'monthly', due_date: '2026-09-25', is_active: true },
    { name: 'Water', frequency: 'monthly', due_date: '2026-09-20', last_paid_date: '2026-10-01' },
  ]

  it('are the active ones, the most overdue first, then the soonest, then by name', () => {
    expect(
      comingUp(bills, '2026-10-20').map((b) => [b.name, b.next_due_date, b.days_until, b.paid])
    ).toEqual([
      ['Phone', '2026-10-05', -15, false],
      ['Power', '2026-10-25', 5, false],
      ['Rent', '2026-10-25', 5, false],
      ['Water', '2026-11-20', 31, true],
    ])
  })

  it('on the Dashboard, are the ones due from today through the days given', () => {
    expect(dueWithin(bills, '2026-10-20', 30).map((b) => b.name)).toEqual(['Power', 'Rent'])
    expect(dueWithin(bills, '2026-10-20', 31).map((b) => b.name)).toEqual([
      'Power',
      'Rent',
      'Water',
    ])
  })
})

describe('the date a payment pays (bill_payments occurrence)', () => {
  it('is the month’s date for a monthly bill, the anniversary for a yearly one, the step for a weekly one', () => {
    const monthly = { frequency: 'monthly', due_date: '2026-01-31' }
    expect(occurrenceOf(monthly, '2026-02-03')).toBe('2026-02-28')
    expect(occurrenceOf(monthly, '2026-03-30')).toBe('2026-03-31')
    const yearly = { frequency: 'yearly', due_date: '2025-01-11' }
    expect(occurrenceOf(yearly, '2026-12-17')).toBe('2027-01-11')
    expect(occurrenceOf(yearly, '2026-12-11')).toBe('2026-01-11')
    const weekly = { frequency: 'weekly', due_date: '2026-11-02' }
    expect(occurrenceOf(weekly, '2026-11-11')).toBe('2026-11-09')
    expect(occurrenceOf(weekly, '2026-10-28')).toBe('2026-11-02')
    expect(occurrenceOf(weekly, '2026-10-20')).toBeNull()
    expect(occurrenceOf(monthly, 'not a date')).toBeNull()
  })

  it('is the date the schedule moves past once that payment is recorded', () => {
    const bills = [
      { frequency: 'monthly', due_date: '2025-08-31' },
      { frequency: 'monthly', due_date: '2025-09-15' },
      { frequency: 'yearly', due_date: '2024-02-29' },
      { frequency: 'yearly', due_date: '2025-11-20' },
      { frequency: 'weekly', due_date: '2025-06-02' },
      { frequency: 'biweekly', due_date: '2025-06-06' },
      { frequency: 'daily', due_date: '2025-06-01' },
    ]
    const after = (bill: { frequency: string; due_date: string }, date: string) =>
      bill.frequency === 'monthly'
        ? addCalendarMonths(date, 1, billDay(bill))
        : bill.frequency === 'yearly'
          ? addCalendarMonths(date, 12, billDay(bill))
          : addDays(date, { weekly: 7, biweekly: 14, daily: 1 }[bill.frequency] ?? 0)
    for (const bill of bills) {
      for (let offset = 0; offset < 400; offset += 3) {
        const day = addDays('2026-01-01', offset)
        const paid = occurrenceOf(bill, day)
        expect(paid, `${bill.frequency} ${bill.due_date} paid ${day}`).not.toBeNull()
        expect(
          nextDueDate({ ...bill, last_paid_date: day }, day),
          `${bill.frequency} ${bill.due_date} paid ${day}`
        ).toBe(after(bill, paid!))
      }
    }
  })

  it('is what Mark paid pays: the next due date, and none once the bill is paid up', () => {
    const bill = { frequency: 'monthly', due_date: '2026-10-05' }
    expect(openOccurrence(bill, '2026-12-17')).toBe('2026-12-05')
    expect(openOccurrence({ ...bill, last_paid_date: '2026-12-02' }, '2026-12-17')).toBeNull()
  })
})

describe('the date a linked payment is recorded as paid on (last_paid_date)', () => {
  const bill = { frequency: 'monthly', due_date: '2026-10-01' }

  it('is the charge’s day when it falls in the period of the date it pays', () => {
    expect(paidDateFor(bill, '2027-01-01', '2027-01-03', '2027-01-04')).toBe('2027-01-03')
  })

  it('moves to the first day of that period when the charge came before it, once it has begun', () => {
    const paid = paidDateFor(bill, '2027-01-01', '2026-12-29', '2027-01-03')
    expect(paid).toBe('2027-01-01')
    expect(isPaidUp({ ...bill, last_paid_date: paid }, '2027-01-03')).toBe(true)
  })

  it('is not asked for before that period has begun: the charge waits for it', () => {
    // Linked on 30 December with its own day, the charge would make December read paid and
    // January overdue. The matcher and Mark paid wait for 1 January instead.
    expect(periodBegun(bill, '2027-01-01', '2026-12-30')).toBe(false)
    expect(periodBegun(bill, '2027-01-01', '2027-01-01')).toBe(true)
  })
})

describe('the days a charge can have paid a date in (the charge window)', () => {
  it('is 3 days either side for weekly, 5 for biweekly, 10 for monthly and 30 for yearly', () => {
    expect(chargeWindow({ frequency: 'weekly' }, '2026-12-10')).toEqual({
      from: '2026-12-07',
      to: '2026-12-13',
    })
    expect(chargeWindow({ frequency: 'biweekly' }, '2026-12-10')).toEqual({
      from: '2026-12-05',
      to: '2026-12-15',
    })
    expect(chargeWindow({ frequency: 'monthly' }, '2026-12-10')).toEqual({
      from: '2026-11-30',
      to: '2026-12-20',
    })
    expect(chargeWindow({ frequency: 'yearly' }, '2027-01-11')).toEqual({
      from: '2026-12-12',
      to: '2027-02-10',
    })
    expect(chargeWindow({ frequency: 'daily' }, '2026-12-10')).toEqual({
      from: '2026-12-10',
      to: '2026-12-10',
    })
  })
})
