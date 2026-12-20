/**
 * The Costs tab's words (loanCostCopy.ts) and what its forms send (costForms.ts), on the invented
 * loan of frontend/src/core/__tests__/loanCosts.test.ts, whose figures come from an independent
 * reference.
 */
import { describe, expect, it } from 'vitest'
import { extraPaymentSavings, loanCosts } from '../../../../../shared/loanCosts'
import { feeBody, policyBody } from '../costForms'
import { formatsFor } from '../loanCopy'
import {
  rateCopy,
  ratePercent,
  savingCopy,
  todayRateCopy,
  totalCopy,
  withoutExtrasCopy,
} from '../loanCostCopy'
import type { InsurancePolicy, LoanCostFee } from '../../../../../shared/loanCosts'
import type { LoanInput } from '../../../../../shared/loanSchedule'

const f = formatsFor('EUR')

const LOAN: LoanInput = {
  principal: 100000,
  interest_rate: 3,
  start_date: '2040-02-15',
  term_months: 120,
  repayment_type: 'annuity_residual',
  residual_amount: 30000,
  bank_rounding: 1,
  payout_date: '2040-01-08',
  prepayments: [{ id: 7, month: 2, amount: 5000, note: '', paid_on: '2040-03-27' }],
}
const POLICIES: InsurancePolicy[] = [
  { id: 1, name: 'Property', yearly_amount: 240, renewal_date: '2040-01-08', until_loan_end: 1 },
  { id: 2, name: 'Life', yearly_amount: 180, renewal_date: '2040-03-01', until_loan_end: 0 },
]
const FEES: LoanCostFee[] = [
  { id: 1, date: '2040-01-08', amount: 500, note: 'Paperwork' },
  { id: 2, date: '2040-03-27', amount: 50, note: 'Extra payment paperwork' },
]

describe("the Costs tab's words", () => {
  it('says what the total is made of, and what the loan costs beyond the amount borrowed', () => {
    expect(totalCopy(loanCosts(LOAN, POLICIES, FEES), f)).toEqual({
      title: 'Total paid: €122,681.65',
      lines: [
        'Installments: €112,873.32, 111 payments up to 15 Apr 2049, interest included.',
        'Extra payments: €5,000.00.',
        'Interim interest: €58.33.',
        'Insurance: €4,200.00, 20 premiums: Property 10 × €240.00, Life 10 × €180.00.',
        'Fees: €550.00.',
        'Less the €100,000.00 borrowed, the loan costs €22,681.65.',
      ],
    })
  })

  it('says how the rate from the payout is worked out', () => {
    const copy = rateCopy(loanCosts(LOAN, POLICIES, FEES), f)
    expect(copy.title).toBe('Effective rate from the payout: 3.8587%')
    expect(copy.lines[0]).toBe(
      'The yearly rate at which the €100,000.00 paid out on 8 Jan 2040 equals all that is paid back, each amount counted on its date: installments, extra payments, interim interest, insurance and fees.'
    )
    expect(ratePercent(0.0385872)).toBe('3.86%')
  })

  it('says the rate from today is the one a bank prints, and what it counts', () => {
    expect(todayRateCopy(loanCosts(LOAN, POLICIES, FEES, '2043-06-20'), f)).toEqual({
      title: 'Effective rate from today: 3.8883%',
      lines: [
        "Banks print this rate on each new repayment plan, so it's the one to compare with your latest plan.",
        'It starts from the €73,071.44 owed on 20 Jun 2043 and counts every payment after that day: installments, planned extra payments, insurance and fees.',
      ],
    })
    expect(todayRateCopy(loanCosts(LOAN, POLICIES, FEES, '2060-01-01'), f).title).toBe(
      'Effective rate from today: none'
    )
  })

  it('says what the rate without extra payments keeps', () => {
    expect(withoutExtrasCopy(loanCosts(LOAN, POLICIES, FEES))).toEqual({
      title: 'Rate without extra payments: 3.7959%',
      lines: [
        'The effective rate from the payout of the same loan with none of its extra payments, and none of the fees paid for them.',
        'Everything else stays in: its rate changes, interim interest, insurance and its other fees.',
      ],
    })
  })

  it('says what an extra payment saves, each part with its sum', () => {
    const [saving] = extraPaymentSavings(LOAN, POLICIES, FEES)
    expect(savingCopy(saving, f)).toEqual({
      title: 'Extra payment of €5,000.00 on 27 Mar 2040: €2,427.56 saved',
      lines: [
        'Without it the last payment would be on 15 Jan 2050, with €20,110.88 of interest. With it, 15 Apr 2049 and €17,873.32: 9 months sooner, €2,237.56 less interest.',
        'Insurance that stops with the loan: 1 premium no longer paid (Property €240.00, 8 Jan 2050).',
        'Fees for it: €50.00 (Extra payment paperwork, 27 Mar 2040).',
        'Net: €2,237.56 + €240.00 − €50.00 = €2,427.56.',
        "Each extra payment is compared on its own, so these rows don't add up exactly to all of them together.",
      ],
    })
  })
})

describe("what the Costs tab's forms send", () => {
  it('sends a policy with its stop as 1 or 0, and a fee with its note', () => {
    expect(
      policyBody({
        name: 'Property',
        yearly_amount: '240,50',
        renewal_date: '2040-01-08',
        until_loan_end: false,
      })
    ).toEqual({
      name: 'Property',
      yearly_amount: 240.5,
      renewal_date: '2040-01-08',
      until_loan_end: 0,
    })
    expect(feeBody({ date: '2040-03-27', amount: '50', note: 'Paperwork' })).toEqual({
      date: '2040-03-27',
      amount: 50,
      note: 'Paperwork',
    })
  })
})
