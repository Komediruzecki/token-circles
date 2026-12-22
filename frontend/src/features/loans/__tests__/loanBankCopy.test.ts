/**
 * The words beside each recalculation in Month by month (loanEventCopy.ts), and what the loan and
 * extra payment forms send for the bank's terms (loanForm.ts, extraPaymentForm.ts). Invented
 * loans; the figures are the independent reference's, as in loanScheduleBank.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { amortizeLoan } from '../../../../../shared/loanSchedule'
import { extraPaymentBody } from '../extraPaymentForm'
import { formatsFor } from '../loanCopy'
import { eventCopy, interimCopy } from '../loanEventCopy'
import { bankValues, BLANK_LOAN, hasBankTerms, loanBody } from '../loanForm'
import type { LoanInput } from '../../../../../shared/loanSchedule'

const f = formatsFor('EUR')

/** 100,000 at 3 % over 120 months, 30,000 residual, first payment 15 February 2040. */
const LOAN: LoanInput = {
  principal: 100000,
  interest_rate: 3,
  start_date: '2040-02-15',
  term_months: 120,
  repayment_type: 'annuity_residual',
  residual_amount: 30000,
  bank_rounding: 1,
  payout_date: '2040-01-08',
}

describe('the "i" beside an extra payment', () => {
  it('says the balance, the day interest, rule 8 and the installment and last payment', () => {
    const { events } = amortizeLoan({
      ...LOAN,
      prepayments: [{ month: 2, amount: 5000, paid_on: '2040-03-27' }],
    })
    expect(eventCopy(events[0], LOAN.start_date, f)).toEqual({
      title: 'Extra payment of €5,000.00 on 27 Mar 2040',
      lines: [
        'Owed: €98,996.89 before, €93,996.89 after.',
        'Day interest: €5.00, for the 12 days since payment 2 (15 Mar 2040) at 3%, paid with the next installment.',
        'Finish sooner, as banks do it: the shortest term whose installment is no higher than €750.93 is 109 payments, at €746.48. 108 payments would need €751.89, more than before.',
        'Installment: €750.93 before, €746.48 after.',
        'Last payment: 15 Jan 2050 before, 15 Apr 2049 after.',
      ],
    })
  })

  it('says one without a day goes on its due date, with no day interest', () => {
    const { events } = amortizeLoan({ ...LOAN, prepayments: [{ month: 10, amount: 2000 }] })
    const copy = eventCopy(events[0], LOAN.start_date, f)
    expect(copy.title).toBe('Extra payment of €2,000.00 with payment 10')
    expect(copy.lines[1]).toBe("Paid on payment 10's due date, so it owes no day interest.")
  })

  it('says what finish sooner does on a loan that does not follow its bank', () => {
    const plain: LoanInput = {
      principal: 100000,
      interest_rate: 5,
      start_date: '2026-01-01',
      term_months: 120,
    }
    const { events } = amortizeLoan({ ...plain, prepayments: [{ month: 6, amount: 5000 }] })
    const copy = eventCopy(events[0], plain.start_date, f)
    expect(copy.lines).toContain(
      'Finish sooner: the installment stays €1,060.66, and the loan ends when the balance runs out at it.'
    )
    expect(copy.lines.find((line) => line.startsWith('Installment'))).toBe(
      'Installment: €1,060.66, unchanged.'
    )
    expect(copy.lines.at(-1)).toMatch(/^Last payment: 1 Dec 2035 before, .* after\.$/)
  })

  it('says pay less keeps the last payment and works the installment out again', () => {
    const { events } = amortizeLoan({
      ...LOAN,
      prepayments: [{ month: 2, amount: 5000, paid_on: '2040-03-27', mode: 'lower' }],
    })
    expect(eventCopy(events[0], LOAN.start_date, f).lines).toContain(
      'Pay less each month: the last payment stays on 15 Jan 2050, and the installment is worked out again for the 118 payments left.'
    )
  })

  it('says when it pays off all that was left', () => {
    const { events } = amortizeLoan({ ...LOAN, prepayments: [{ month: 3, amount: 900000 }] })
    expect(eventCopy(events[0], LOAN.start_date, f).lines).toContain(
      'It pays off all that was left, so no payments come after it.'
    )
  })
})

describe('the "i" beside a rate change', () => {
  it('says the installment is worked out again for the same end date', () => {
    const { events } = amortizeLoan({ ...LOAN, rate_periods: [{ rate: 4.2, start_month: 25 }] })
    expect(eventCopy(events[0], LOAN.start_date, f)).toEqual({
      title: 'Rate change on 15 Feb 2042: 3% to 4.2%',
      lines: [
        'Owed then: €87,625.59.',
        'The installment is worked out again at the new rate for the 96 payments left, so the last payment stays on 15 Jan 2050.',
        'Installment: €750.93 before, €812.79 after.',
        'Last payment: 15 Jan 2050, unchanged.',
      ],
    })
  })

  it('says an equal-principal loan keeps its principal', () => {
    const { events } = amortizeLoan({
      ...LOAN,
      repayment_type: 'equal_principal',
      residual_amount: null,
      rate_periods: [{ rate: 4.2, start_month: 25 }],
    })
    const copy = eventCopy(events[0], LOAN.start_date, f)
    expect(copy.lines).toContain('The principal stays €833.33 a month: only the interest changes.')
    expect(copy.lines).toContain('Principal each month: €833.33, unchanged.')
  })
})

describe('the interim interest', () => {
  it('says the days, from when to when, and how it is counted', () => {
    const { interim } = amortizeLoan(LOAN)
    expect(interimCopy(interim!, f)).toEqual({
      title: 'Interim interest: €58.33',
      lines: [
        'For the 7 days from the payout on 8 Jan 2040 to 15 Jan 2040, when the first installment period starts.',
        '€100,000.00 at 3% a year, for 7 of a 360-day year. Paid once, on 15 Jan 2040.',
      ],
    })
  })
})

describe('what the forms send for the bank terms', () => {
  const basics = {
    ...BLANK_LOAN,
    name: 'Flat',
    principal: '100000',
    interest_rate: '3',
    term_months: '120',
    start_date: '2040-02-15',
  }

  it('sends what it always sent for a loan with no type, and its net worth answer', () => {
    expect(loanBody(basics)).toEqual({
      name: 'Flat',
      principal: 100000,
      interest_rate: 3,
      term_months: 120,
      start_date: '2040-02-15',
      rate_periods: [],
      // A new loan counts unless its switch is turned off, with no property.
      in_net_worth: 1,
      property_account_id: null,
    })
    // Not answered yet stays so: nothing is sent until the switch is moved.
    expect(loanBody({ ...basics, in_net_worth: null })).not.toHaveProperty('in_net_worth')
  })

  it('sends the terms with a type, the residual only for a residual loan', () => {
    expect(
      loanBody({
        ...basics,
        repayment_type: 'annuity_residual',
        residual_amount: '30000',
        payout_date: '2040-01-08',
        interest_only_months: '3',
      })
    ).toMatchObject({
      repayment_type: 'annuity_residual',
      residual_amount: 30000,
      interest_method: 'proportional',
      bank_rounding: 1,
      payout_date: '2040-01-08',
      interest_only_months: 3,
    })
    expect(
      loanBody({
        ...basics,
        repayment_type: 'annuity',
        residual_amount: '30000',
        bank_rounding: false,
      })
    ).toMatchObject({ residual_amount: null, bank_rounding: 0, payout_date: null })
  })

  it('sends every term as none when a loan that had them is set back to none', () => {
    expect(loanBody(basics, true, true)).toMatchObject({
      repayment_type: null,
      residual_amount: null,
      interest_method: null,
      bank_rounding: null,
      payout_date: null,
      interest_only_months: null,
    })
  })

  it('opens a stored loan with its terms, and one without with the defaults', () => {
    const stored = {
      repayment_type: 'annuity_residual' as const,
      residual_amount: 30000,
      interest_method: 'conformal' as const,
      bank_rounding: 1,
      payout_date: '2040-01-08',
      interest_only_months: 3,
    }
    expect(hasBankTerms(stored)).toBe(true)
    expect(bankValues(stored)).toEqual({
      repayment_type: 'annuity_residual',
      residual_amount: '30000',
      interest_method: 'conformal',
      bank_rounding: true,
      payout_date: '2040-01-08',
      interest_only_months: '3',
    })
    expect(hasBankTerms({ repayment_type: null, bank_rounding: null })).toBe(false)
    expect(bankValues(undefined)).toMatchObject({ repayment_type: '', bank_rounding: true })
  })

  it('sends an extra payment the day it was paid only when it has one', () => {
    const values = { month: '2', amount: '5000', note: '' }
    expect(extraPaymentBody({ ...values, paid_on: '' })).toEqual({
      month: 2,
      amount: 5000,
      note: '',
    })
    expect(extraPaymentBody({ ...values, paid_on: '2040-03-27' })).toMatchObject({
      paid_on: '2040-03-27',
    })
    expect(extraPaymentBody({ ...values, paid_on: '' }, true)).toMatchObject({ paid_on: null })
  })
})
