import { describe, expect, it } from 'vitest'
import { daysToDue, dueDateLabel, dueInWords, farDateWarning, nextDue } from '../billDue'

describe('nextDue', () => {
  it('is the date the runtimes say the bill falls due next', () => {
    expect(nextDue({ due_date: '2026-08-20', next_due_date: '2026-10-20' })).toBe('2026-10-20')
  })

  it('is the first due date for an answer without one', () => {
    expect(nextDue({ due_date: '2026-08-20' })).toBe('2026-08-20')
    expect(nextDue({ due_date: '2026-08-20', next_due_date: null })).toBe('2026-08-20')
  })
})

describe('daysToDue', () => {
  const bill = { due_date: '2026-08-20', next_due_date: '2026-10-20' }

  it('counts the days from today to the next due date', () => {
    expect(daysToDue(bill, '2026-10-08')).toBe(12)
    expect(daysToDue(bill, '2026-10-20')).toBe(0)
    expect(daysToDue(bill, '2026-10-23')).toBe(-3)
  })

  it('counts whole days across a change of clocks', () => {
    expect(daysToDue({ due_date: '2026-10-01', next_due_date: '2026-11-01' }, '2026-10-20')).toBe(
      12
    )
  })
})

describe('dueInWords', () => {
  it('says when, in words', () => {
    expect(dueInWords(12)).toBe('Due in 12 days')
    expect(dueInWords(1)).toBe('Due tomorrow')
    expect(dueInWords(0)).toBe('Due today')
    expect(dueInWords(-1)).toBe('1 day overdue')
    expect(dueInWords(-5)).toBe('5 days overdue')
  })
})

describe('dueDateLabel', () => {
  it('writes the date as it is on the calendar, with or without the year', () => {
    expect(dueDateLabel('2026-10-20')).toBe('20 Oct 2026')
    expect(dueDateLabel('2026-10-20', false)).toBe('20 Oct')
    expect(dueDateLabel('2026-01-01')).toBe('1 Jan 2026')
  })

  it('gives back what it cannot read', () => {
    expect(dueDateLabel('soon')).toBe('soon')
  })
})

// The audit's monthly row: its first date's year moved on by one, so the bill read "Due in 255
// days", and the editor took a monthly bill 8 months out without a word.
describe('farDateWarning', () => {
  const today = '2026-12-17'

  it('asks about the year when a date is months beyond one period', () => {
    expect(farDateWarning('2027-08-17', 'monthly', 'bill', today)).toBe(
      "That's 8 months away, and this bill is monthly. Is the year right?"
    )
    expect(farDateWarning('2028-02-20', 'yearly', 'subscription', today)).toBe(
      "That's 14 months away, and this subscription is yearly. Is the year right?"
    )
  })

  it('asks about the date when it is nearer, in weeks or days', () => {
    expect(farDateWarning('2027-01-28', 'monthly', 'bill', today)).toBe(
      "That's 6 weeks away, and this bill is monthly. Is the date right?"
    )
    expect(farDateWarning('2026-12-27', 'weekly', 'bill', today)).toBe(
      "That's 10 days away, and this bill is weekly. Is the date right?"
    )
    expect(farDateWarning('2027-03-20', 'monthly', 'bill', today)).toBe(
      "That's 3 months away, and this bill is monthly. Is the date right?"
    )
  })

  it('says nothing about a date within one period, or one in the past', () => {
    expect(farDateWarning('2027-01-17', 'monthly', 'bill', today)).toBeNull()
    expect(farDateWarning('2027-12-17', 'yearly', 'bill', today)).toBeNull()
    expect(farDateWarning('2026-12-31', 'biweekly', 'bill', today)).toBeNull()
    expect(farDateWarning('2026-04-02', 'monthly', 'bill', today)).toBeNull()
    expect(farDateWarning('', 'monthly', 'bill', today)).toBeNull()
  })

  it('counts years past two', () => {
    expect(farDateWarning('2029-06-01', 'yearly', 'bill', today)).toBe(
      "That's 2 years away, and this bill is yearly. Is the year right?"
    )
  })
})
