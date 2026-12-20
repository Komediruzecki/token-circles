/**
 * What a loan costs, its effective rate (rule 11) and what each extra payment saves
 * (shared/loanCosts.ts). Invented loan; every expected figure comes from an independent reference
 * in Python's Decimal and floats (premiums by anniversary, the rate found by bisection), not from
 * the engine.
 *
 * The loan: 100,000 at 3 % over 120 months, 30,000 left for the last installment, paid out on
 * 8 January 2040, first payment 15 February 2040, the bank's rounding. 5,000 more on 27 March 2040
 * finishes it 9 months sooner. Property insurance of 240 a year renews on 8 January and stops when
 * the loan ends; life insurance of 180 a year renews on 1 March and runs to the loan's planned end
 * whatever happens. Fees: 500 on 8 January 2040 for the paperwork, 50 on 27 March 2040 for the
 * extra payment's.
 */

import { describe, expect, it } from 'vitest'
import {
  effectiveRateOf,
  extraPaymentSavings,
  insurancePremiums,
  loanCosts,
  yearsBetween,
} from '../../../../shared/loanCosts'
import type { InsurancePolicy, LoanCostFee } from '../../../../shared/loanCosts'
import type { LoanInput } from '../../../../shared/loanSchedule'

process.env.TZ = 'Pacific/Kiritimati'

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

describe('time in years, as the directive counts it', () => {
  it('counts whole months back from the day, then the days left over 365', () => {
    expect(yearsBetween('2040-01-08', '2040-01-08')).toBe(0)
    expect(yearsBetween('2040-01-08', '2041-01-08')).toBe(1)
    expect(yearsBetween('2040-01-08', '2040-02-15')).toBeCloseTo(1 / 12 + 7 / 365, 12)
    // Back one month from 29 February is 29 January, before the 31st: no whole month yet.
    expect(yearsBetween('2040-01-31', '2040-02-29')).toBeCloseTo(29 / 365, 12)
  })
})

describe('the effective rate (EKS)', () => {
  it('is the rate at which the payout equals what is paid back, each at its time', () => {
    // 1,000 out, 1,100 back a year later: 10 %.
    expect(
      effectiveRateOf('2040-01-01', [
        { date: '2040-01-01', amount: 1000 },
        { date: '2041-01-01', amount: -1100 },
      ])
    ).toBeCloseTo(0.1, 12)
    // Nothing paid back: there is no rate.
    expect(effectiveRateOf('2040-01-01', [{ date: '2040-01-01', amount: 1000 }])).toBeNull()
  })

  it('comes to the conformal rate for a loan with no charges: (1.0025)^12 - 1', () => {
    const plain = {
      ...LOAN,
      prepayments: [],
      residual_amount: null,
      repayment_type: 'annuity' as const,
    }
    // 3.04179 %, against the conformal 3.04160 %: the cents the bank rounds to.
    expect(loanCosts(plain, [], []).effectiveRate!).toBeCloseTo(0.030417885, 8)
    expect(Math.abs(loanCosts(plain, [], []).effectiveRate! - (1.0025 ** 12 - 1))).toBeLessThan(
      0.00001
    )
  })

  it('counts the insurance and the fees: 3.8587 % from the payout, 3.7959 % without extras', () => {
    const costs = loanCosts(LOAN, POLICIES, FEES)
    expect(costs.effectiveRate!).toBeCloseTo(0.03858728, 7)
    expect(costs.withoutExtrasRate!).toBeCloseTo(0.03795931, 7)
  })
})

describe('the effective rate from today', () => {
  it('starts from what is owed today and counts every later flow: 3.8883 % from 20 June 2043', () => {
    const costs = loanCosts(LOAN, POLICIES, FEES, '2043-06-20')
    // 100,000, less the principal of every installment due by then and the 5,000 paid in 2040.
    expect(costs).toMatchObject({ today: '2043-06-20', owedToday: 73071.44 })
    expect(costs.todayRate!).toBeCloseTo(0.038883459, 8)
  })

  it('comes to the conformal rate from a due date, with no charges after it', () => {
    expect(loanCosts(LOAN, [], [], '2043-06-15').todayRate!).toBeCloseTo(0.030415929, 8)
  })

  it("is the payout's rate before the payout, and there is none once the loan is repaid", () => {
    const before = loanCosts(LOAN, POLICIES, FEES, '2039-12-01')
    expect(before.today).toBe('2040-01-08')
    expect(before.todayRate).toBe(before.effectiveRate)
    expect(loanCosts(LOAN, POLICIES, FEES, '2060-01-01').todayRate).toBeNull()
    expect(loanCosts(LOAN, POLICIES, FEES).todayRate).toBeNull()
  })
})

describe('insurance premiums', () => {
  it('falls on each anniversary of the renewal day while the policy runs', () => {
    const premiums = insurancePremiums(POLICIES, '2040-01-08', '2049-04-15', '2050-01-15')
    expect(premiums).toHaveLength(20)
    const property = premiums.filter((p) => p.policy === 'Property').map((p) => p.date)
    expect(property[0]).toBe('2040-01-08')
    expect(property.at(-1)).toBe('2049-01-08')
    // Life runs to the planned end, so it is paid in March 2049 too, after the loan's own end.
    const life = premiums.filter((p) => p.policy === 'Life').map((p) => p.date)
    expect(life).toHaveLength(10)
    expect(life.at(-1)).toBe('2049-03-01')
  })

  it('reads a renewal day given years later as the same day of the year', () => {
    const later = [{ ...POLICIES[0], renewal_date: '2046-01-08' }]
    expect(insurancePremiums(later, '2040-01-08', '2049-04-15', '2050-01-15')).toHaveLength(10)
  })
})

describe('what the loan costs', () => {
  it('adds up the installments, the extra payment, interim interest, insurance and fees', () => {
    const costs = loanCosts(LOAN, POLICIES, FEES)
    expect(costs).toMatchObject({
      from: '2040-01-08',
      to: '2049-04-15',
      plannedTo: '2050-01-15',
      payments: 111,
      installments: 112873.32,
      extraPayments: 5000,
      interim: 58.33,
      insurance: 4200,
      fees: 550,
      totalPaid: 122681.65,
      principal: 100000,
      costOfCredit: 22681.65,
    })
  })
})

describe('what each extra payment saves', () => {
  it('ends 9 months sooner, saves 2,237.56 of interest and a 240 premium, less a 50 fee', () => {
    const [saving] = extraPaymentSavings(LOAN, POLICIES, FEES)
    expect(saving).toMatchObject({
      id: 7,
      date: '2040-03-27',
      amount: 5000,
      endWith: '2049-04-15',
      endWithout: '2050-01-15',
      monthsEarlier: 9,
      interestWith: 17873.32,
      interestWithout: 20110.88,
      interestSaved: 2237.56,
      insuranceSaved: 240,
      feesPaid: 50,
      net: 2427.56,
    })
    expect(saving.premiumsSaved).toEqual([
      { date: '2050-01-08', amount: 240, policy: 'Property', policyId: 1 },
    ])
    expect(saving.fees.map((fee) => fee.id)).toEqual([2])
    // The net is the sum it says it is, to the cent.
    expect(Math.round(saving.net! * 100)).toBe(
      Math.round((saving.interestSaved! + saving.insuranceSaved - saving.feesPaid) * 100)
    )
  })

  it('gives a fee to the first extra payment of its installment period only', () => {
    const two: LoanInput = {
      ...LOAN,
      prepayments: [
        { id: 7, month: 2, amount: 5000, paid_on: '2040-03-27' },
        { id: 8, month: 2, amount: 1000, paid_on: '2040-04-02' },
      ],
    }
    const savings = extraPaymentSavings(two, POLICIES, FEES)
    expect(savings.map((s) => s.feesPaid)).toEqual([50, 0])
  })
})
