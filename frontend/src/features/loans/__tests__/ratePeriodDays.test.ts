/**
 * A rate a bank's plan states "from" a day is charged on the interest from that day, so the first
 * installment at it is the one due a month later. On a loan due on the 1st, a rate from 1 March
 * 2028 is first paid with payment 11, due 1 April 2028, not with payment 10, due 1 March: entered
 * from payment 10, every installment after comes out 14 cents off (an independent Decimal
 * reference: 876.38 against 876.24). The form says each payment's due day and the day its interest
 * starts beside "From payment", so the day on the plan is the day on the screen.
 */
/* eslint-disable sonarjs/no-floating-point-equality -- the installments are exact cents. */
import { describe, expect, it } from 'vitest'
import { amortizeLoan } from '../../../../../shared/loanSchedule'
import { periodDayHint } from '../loanForm'
import type { LoanInput } from '../../../../../shared/loanSchedule'

process.env.TZ = 'Pacific/Pago_Pago'

/** 150,000 at 3.1 % over 240 months, the first payment on 1 June 2027, the bank's rounding. */
const LOAN: LoanInput = {
  principal: 150000,
  interest_rate: 3.1,
  start_date: '2027-06-01',
  term_months: 240,
  repayment_type: 'annuity',
  bank_rounding: 1,
}

const from = (start_month: number) =>
  amortizeLoan({ ...LOAN, rate_periods: [{ rate: 3.6, start_month }] }).rows

describe('a rate from 1 March', () => {
  it('is first paid with payment 11, due 1 April, whose interest runs from 1 March', () => {
    expect(periodDayHint(LOAN.start_date, '11', 'from', '240')).toBe(
      'Due 1 Apr 2028, on interest from 1 Mar 2028.'
    )
    // Payment 10's interest is February's: it is not the payment a rate from 1 March starts with.
    expect(periodDayHint(LOAN.start_date, '10', 'from', '240')).toBe(
      'Due 1 Mar 2028, on interest from 1 Feb 2028.'
    )
    expect(periodDayHint(LOAN.start_date, '11', 'to', '240')).toBe(
      'Due 1 Apr 2028, the last at this rate.'
    )
  })

  it('charges payment 10 at the old rate and payment 11 at the new one', () => {
    const rows = from(11)
    expect(rows[9]).toMatchObject({ date: '2028-03-01', rate: 3.1, payment: 839.43 })
    expect(rows[10]).toMatchObject({ date: '2028-04-01', rate: 3.6, payment: 876.24 })
  })

  it('comes out 14 cents a month off when entered from payment 10', () => {
    expect(from(10)[10].payment).toBe(876.38)
    expect(Math.round((from(10)[10].payment - from(11)[10].payment) * 100)).toBe(14)
  })

  it('says nothing for a payment the loan does not have, or without a start date', () => {
    expect(periodDayHint(LOAN.start_date, '241', 'from', '240')).toBeNull()
    expect(periodDayHint(LOAN.start_date, '0', 'from', '240')).toBeNull()
    expect(periodDayHint(LOAN.start_date, '2.5', 'from', '240')).toBeNull()
    expect(periodDayHint('', '11', 'from', '240')).toBeNull()
    // The first payment's interest runs from the start of the first installment period.
    expect(periodDayHint(LOAN.start_date, '1', 'from', '240')).toBe(
      'Due 1 Jun 2027, on interest from 1 May 2027.'
    )
  })
})
