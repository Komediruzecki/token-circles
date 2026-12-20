/**
 * The next charge of a monthly or yearly run is a calendar month or year on, kept to the month's
 * last day (chargePatterns.ts addPeriod, nextDueDate). setUTCMonth() overflowed instead: a charge
 * on 31 January was due again on 3 March, and stayed on the 3rd from then on.
 */
import { describe, expect, it } from 'vitest'
import { addPeriod, nextDueDate, parseDay, toIsoDate } from '../chargePatterns'

describe('the next charge on the calendar', () => {
  it('lands on the last day of a shorter month, and goes back to the 31st after it', () => {
    expect(toIsoDate(addPeriod(parseDay('2027-01-31'), 'monthly'))).toBe('2027-02-28')
    expect(nextDueDate(parseDay('2027-01-31'), 'monthly', parseDay('2027-02-10'))).toBe(
      '2027-02-28'
    )
    expect(nextDueDate(parseDay('2027-01-31'), 'monthly', parseDay('2027-03-01'))).toBe(
      '2027-03-31'
    )
  })

  it('keeps a yearly charge on 29 February to 28 February in a common year', () => {
    expect(toIsoDate(addPeriod(parseDay('2028-02-29'), 'yearly'))).toBe('2029-02-28')
  })

  it('counts weeks as days, whatever the clocks do', () => {
    // Zagreb's clocks go forward on 28 March 2027.
    expect(toIsoDate(addPeriod(parseDay('2027-03-25'), 'weekly'))).toBe('2027-04-01')
    expect(toIsoDate(addPeriod(parseDay('2027-03-20'), 'biweekly'))).toBe('2027-04-03')
  })
})
