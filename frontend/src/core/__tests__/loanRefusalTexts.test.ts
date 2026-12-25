/**
 * Why a loan, one of its rate periods, an extra payment, a policy or a fee is refused: each sentence in
 * English, and none kept in the language it was first read in. Both runtimes run these rules; which
 * bodies they take is held by loanSchema.test.ts and loanSchemaBank.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { checkFeeCreate, checkInsuranceCreate } from '../../../../shared/loanCostSchema'
import {
  checkLinkRun,
  checkNotThisLoan,
  checkTakeBack,
  LOAN_HISTORY_MESSAGES,
} from '../../../../shared/loanHistory/schema'
import {
  checkExtraPaymentCreate,
  checkLoanCreate,
  checkRatePeriodCreate,
} from '../../../../shared/loanSchema'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'
import type { Checked } from '../../../../shared/refusal'

const LOAN = {
  name: 'Car',
  principal: 15000,
  interest_rate: 4.5,
  term_months: 60,
  start_date: '2026-01-15',
  rate_periods: [],
}
const RESIDUAL = { repayment_type: 'annuity_residual' }
const EXTRA = { month: 3, amount: 500 }
const PERIOD = { rate: 5, start_month: 3 }
const POLICY = {
  name: 'POLICY-A',
  yearly_amount: 240,
  renewal_date: '2026-01-15',
  until_loan_end: 1,
}
const FEE = { date: '2026-01-15', amount: 50, note: '' }

const LINK = { transaction_id: 7, due_date: '2026-01-15', amount: 100 }
const OUTSIDE = { ...LINK, transaction_id: null }

const loan = (body: object) => () => checkLoanCreate({ ...LOAN, ...body })
const period = (body: object) => () => checkRatePeriodCreate({ ...PERIOD, ...body }, 60)
const extra =
  (body: object, start = '2026-01-15') =>
  () =>
    checkExtraPaymentCreate({ ...EXTRA, ...body }, 60, start)
const policy = (body: object) => () => checkInsuranceCreate({ ...POLICY, ...body })
const fee = (body: object) => () => checkFeeCreate({ ...FEE, ...body })

const link = (body: object) => () => checkLinkRun({ links: [{ ...LINK, ...body }] })

type Refused = readonly [check: () => Checked<unknown>, field: string, sentence: string]
const REFUSALS: readonly Refused[] = [
  [loan({ name: '' }), 'name', 'Give the loan a name.'],
  [loan({ name: 'x'.repeat(101) }), 'name', 'Keep the name to 100 characters or fewer.'],
  [loan({ principal: '' }), 'principal', 'Enter the amount you borrowed.'],
  [loan({ principal: 'much' }), 'principal', 'Enter the amount as a number, like 15000.'],
  [loan({ principal: 0 }), 'principal', 'Enter an amount more than zero.'],
  [loan({ principal: 1.005 }), 'principal', 'Use at most two decimal places, like 15000.50.'],
  [loan({ principal: 1e12 }), 'principal', 'Enter an amount below one trillion.'],
  [
    loan({ interest_rate: '' }),
    'interest_rate',
    'Enter the interest rate, or 0 for an interest-free loan.',
  ],
  [loan({ interest_rate: 'low' }), 'interest_rate', 'Enter the rate as a number, like 4.5.'],
  [loan({ interest_rate: 101 }), 'interest_rate', 'Enter a rate from 0 to 100.'],
  [loan({ term_months: '' }), 'term_months', 'Enter the term in months, like 60.'],
  [loan({ term_months: 1201 }), 'term_months', 'Enter a whole number of months from 1 to 1200.'],
  [loan({ start_date: '' }), 'start_date', 'Choose the date the first payment is due.'],
  [loan({ start_date: '2026-02-30' }), 'start_date', 'Enter a real date, written like 2026-03-15.'],
  [loan({ rate_periods: 'none' }), 'rate_periods', 'Send the rate periods as a list.'],
  [loan({ repayment_type: 'other' }), 'repayment_type', 'Choose the loan type from the list.'],
  [
    loan(RESIDUAL),
    'residual_amount',
    'Enter the residual value: what the last installment repays on top.',
  ],
  [
    loan({ ...RESIDUAL, residual_amount: 'much' }),
    'residual_amount',
    'Enter the residual value as a number, like 30000.',
  ],
  [
    loan({ ...RESIDUAL, residual_amount: 1.005 }),
    'residual_amount',
    'Use at most two decimal places, like 30000.50.',
  ],
  [
    loan({ ...RESIDUAL, residual_amount: 15000 }),
    'residual_amount',
    'Keep the residual value below the amount borrowed.',
  ],
  [
    loan({ interest_method: 'other' }),
    'interest_method',
    'Choose how the bank turns the yearly rate into a monthly one.',
  ],
  [loan({ bank_rounding: 'maybe' }), 'bank_rounding', 'Say yes or no to rounding like the bank.'],
  [loan({ payout_date: 'soon' }), 'payout_date', 'Enter a real date, written like 2026-03-15.'],
  [
    loan({ payout_date: '2026-02-01' }),
    'payout_date',
    'Choose a payout day on or before the first payment is due.',
  ],
  [
    loan({ interest_only_months: 1.5 }),
    'interest_only_months',
    'Enter a whole number of months, like 6, or leave it empty for none.',
  ],
  [
    loan({ interest_only_months: 60 }),
    'interest_only_months',
    'Keep the interest-only months below the term.',
  ],
  [
    loan({ in_net_worth: 'maybe' }),
    'in_net_worth',
    'Say yes or no to counting the loan in net worth.',
  ],
  [
    loan({ property_account_id: 'home' }),
    'property_account_id',
    'Choose one of your property accounts, or none.',
  ],
  [period({ rate: '' }), 'rate', 'Enter the rate for these payments.'],
  [period({ start_month: 61 }), 'start_month', 'Enter a payment from 1 to 60.'],
  [
    period({ end_month: 2 }),
    'end_month',
    'Enter a payment from 3 to 60, or leave it empty for the end of the loan.',
  ],
  [extra({ month: '' }), 'month', 'Choose which payment the extra payment goes with.'],
  [extra({ amount: '' }), 'amount', 'Enter the amount of the extra payment.'],
  [extra({ amount: 'much' }), 'amount', 'Enter the amount as a number, like 1000.'],
  [extra({ amount: 1.005 }), 'amount', 'Use at most two decimal places, like 1000.50.'],
  [extra({ note: 5 }), 'note', 'Write the note as text.'],
  [
    extra({ paid_on: 'soon' }),
    'paid_on',
    'Enter a real date, written like 2026-03-15, or leave it empty.',
  ],
  [
    extra({ paid_on: '2026-03-15' }, 'soon'),
    'paid_on',
    "This loan's first payment date cannot be read, so there is no day to count from.",
  ],
  [
    extra({ paid_on: '2025-03-15' }),
    'paid_on',
    "Choose a day from 15 Jan 2026 to 15 Dec 2030, the loan's first and last payment.",
  ],
  [policy({ name: '' }), 'name', 'Name the policy, like Property insurance.'],
  [policy({ name: 'x'.repeat(101) }), 'name', 'Keep the name to 100 characters or fewer.'],
  [policy({ yearly_amount: '' }), 'yearly_amount', 'Enter the yearly premium.'],
  [policy({ yearly_amount: 'much' }), 'yearly_amount', 'Enter the premium as a number, like 240.'],
  [
    policy({ yearly_amount: 1.005 }),
    'yearly_amount',
    'Use at most two decimal places, like 240.50.',
  ],
  [policy({ yearly_amount: 0 }), 'yearly_amount', 'Enter an amount more than zero.'],
  [policy({ yearly_amount: 1e12 }), 'yearly_amount', 'Enter an amount below one trillion.'],
  [policy({ renewal_date: '' }), 'renewal_date', 'Choose a day it renews on.'],
  [policy({ renewal_date: 'soon' }), 'renewal_date', 'Enter a real date, written like 2026-03-15.'],
  [
    policy({ until_loan_end: 'maybe' }),
    'until_loan_end',
    'Say yes or no to stopping it when the loan is repaid.',
  ],
  [fee({ date: '' }), 'date', 'Choose the day the fee was paid.'],
  [fee({ amount: '' }), 'amount', 'Enter the fee.'],
  [fee({ amount: 'much' }), 'amount', 'Enter the fee as a number, like 50.'],
  [fee({ amount: 1.005 }), 'amount', 'Use at most two decimal places, like 50.25.'],
  [fee({ note: 5 }), 'note', 'Write the note as text.'],
  [() => checkLinkRun({ links: [] }), 'links', 'Choose at least one payment to link.'],
  [
    () => checkLinkRun({ links: Array.from({ length: 1001 }, () => ({})) }),
    'links',
    'Link at most 1000 payments at a time.',
  ],
  [
    link({ transaction_id: 'x' }),
    'links[0].transaction_id',
    'Name the transaction that paid it, or none when it was paid another way.',
  ],
  [link({ due_date: 'soon' }), 'links[0].due_date', 'Give each payment the date it was due.'],
  [
    link({ role: 'gift' }),
    'links[0].role',
    'Say what each payment was: an installment, an extra payment, a fee, interim interest, insurance or the payout.',
  ],
  [link({ amount: -1 }), 'links[0].amount', 'Give each payment the amount that counts, 0 or more.'],
  [
    link({ found_by: 'nobody' }),
    'links[0].found_by',
    "Say who found each payment: the app's proposal or you.",
  ],
  [
    () => checkLinkRun({ links: [LINK, LINK] }),
    'links[1].transaction_id',
    'That transaction is in the list twice for the same date.',
  ],
  [
    () => checkLinkRun({ links: [OUTSIDE, OUTSIDE] }),
    'links[1].due_date',
    'That date is in the list twice as paid another way.',
  ],
  [
    () => checkNotThisLoan({}),
    'transaction_ids',
    'Choose the transactions that are not this loan.',
  ],
  [() => checkTakeBack({}), 'payment_ids', 'Choose the linked payments to take back.'],
]

const why = ([check, field]: Refused): string => {
  const checked = check()
  return checked.ok ? 'not refused' : (checked.fields[field] ?? 'no word on it')
}

afterEach(() => openLanguage('en'))

describe('why a loan or what is on it is refused', () => {
  it.each(REFUSALS)('%#: %s', (...refusal) => {
    expect(why(refusal)).toBe(refusal[2])
  })

  // What the two runtimes find once the body itself is right.
  it('says what is wrong with a payment that is stored', () => {
    const { chargeMissing, chargeTakenByBill, chargeTakenByLoan } = LOAN_HISTORY_MESSAGES
    const { notThisLoan, outsideAlready, runMissing } = LOAN_HISTORY_MESSAGES
    expect({
      ...{ chargeMissing, chargeTakenByBill, chargeTakenByLoan },
      ...{ notThisLoan, outsideAlready, runMissing },
    }).toEqual({
      chargeMissing: "That transaction isn't in this loan's profile.",
      chargeTakenByBill: 'That transaction already pays a bill.',
      chargeTakenByLoan: 'That transaction is already linked to a loan.',
      notThisLoan: 'You said that transaction is not this loan. Pick another one.',
      outsideAlready: 'That date is already marked as paid another way.',
      runMissing: 'Those payments were already taken back.',
    })
  })

  it('is said in the language of the moment', async () => {
    for (const refusal of REFUSALS) why(refusal)
    await openLanguage('en-XA')
    const page = document.createElement('div')
    page.replaceChildren(
      ...REFUSALS.map((refusal) =>
        Object.assign(document.createElement('p'), { textContent: why(refusal) })
      )
    )
    expect(unmovedTexts(page)).toEqual([])
  })
})
