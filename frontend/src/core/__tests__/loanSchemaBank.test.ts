/**
 * The bank's terms on a loan and the day on an extra payment, as both runtimes check them
 * (shared/loanSchema.ts). Invented loans throughout.
 */
import { describe, expect, it } from 'vitest'
import {
  checkExtraPaymentCreate,
  checkExtraPaymentEdit,
  checkLoanCreate,
  checkLoanEdit,
  LOAN_MESSAGES as M,
  paidOnRangeMessage,
} from '../../../../shared/loanSchema'

const LOAN = {
  name: 'Flat',
  principal: 100000,
  interest_rate: 3,
  term_months: 120,
  start_date: '2027-02-15',
  rate_periods: [],
}

const BANK = {
  repayment_type: 'annuity_residual',
  residual_amount: 30000,
  interest_method: 'proportional',
  bank_rounding: true,
  payout_date: '2027-01-08',
  interest_only_months: 6,
}

const refused = (checked: { ok: boolean; fields?: Record<string, string> }) =>
  checked.ok ? null : checked.fields

describe("a loan's bank terms", () => {
  it('keeps them as checked: the type, the residual, the method, the rounding as 1, the payout, the months', () => {
    expect(checkLoanCreate({ ...LOAN, ...BANK, residual_amount: '30000.50' })).toEqual({
      ok: true,
      value: {
        ...LOAN,
        repayment_type: 'annuity_residual',
        residual_amount: 30000.5,
        interest_method: 'proportional',
        bank_rounding: 1,
        payout_date: '2027-01-08',
        interest_only_months: 6,
        in_net_worth: 1,
        property_account_id: null,
      },
    })
  })

  it('stores each one empty when sent empty, and 0 interest-only months as none', () => {
    const checked = checkLoanCreate({
      ...LOAN,
      repayment_type: '',
      residual_amount: '',
      interest_method: null,
      bank_rounding: '',
      payout_date: '',
      interest_only_months: 0,
    })
    expect(checked).toMatchObject({
      ok: true,
      value: {
        repayment_type: null,
        residual_amount: null,
        interest_method: null,
        bank_rounding: null,
        payout_date: null,
        interest_only_months: null,
      },
    })
    expect(checkLoanCreate({ ...LOAN, bank_rounding: false })).toMatchObject({
      value: { bank_rounding: 0 },
    })
  })

  it('refuses a type, a method or a rounding it cannot read, at each field', () => {
    expect(
      refused(
        checkLoanCreate({
          ...LOAN,
          repayment_type: 'balloon',
          interest_method: 'daily',
          bank_rounding: 'maybe',
        })
      )
    ).toEqual({
      repayment_type: M.repaymentType,
      interest_method: M.interestMethod,
      bank_rounding: M.bankRounding,
    })
  })

  it('asks a residual loan for its residual, and keeps it below the amount borrowed', () => {
    expect(refused(checkLoanCreate({ ...LOAN, repayment_type: 'annuity_residual' }))).toEqual({
      residual_amount: M.residual,
    })
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, residual_amount: 100000 }))).toEqual({
      residual_amount: M.residualBelow,
    })
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, residual_amount: 'a lot' }))).toEqual({
      residual_amount: M.residualNumber,
    })
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, residual_amount: 1.234 }))).toEqual({
      residual_amount: M.residualCents,
    })
  })

  it('keeps no residual for a type that takes none, and an optional one for equal principal', () => {
    expect(checkLoanCreate({ ...LOAN, ...BANK, repayment_type: 'annuity' })).toMatchObject({
      ok: true,
      value: { repayment_type: 'annuity', residual_amount: null },
    })
    expect(
      checkLoanCreate({ ...LOAN, ...BANK, repayment_type: 'equal_principal', residual_amount: '' })
    ).toMatchObject({ ok: true, value: { residual_amount: null } })
    expect(checkLoanCreate({ ...LOAN, ...BANK, repayment_type: 'equal_principal' })).toMatchObject({
      ok: true,
      value: { residual_amount: 30000 },
    })
  })

  it('refuses a payout after the first payment, and interest-only months that fill the term', () => {
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, payout_date: '2027-02-16' }))).toEqual({
      payout_date: M.payoutAfterStart,
    })
    expect(checkLoanCreate({ ...LOAN, ...BANK, payout_date: '2027-02-15' }).ok).toBe(true)
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, payout_date: '2027-02-30' }))).toEqual({
      payout_date: M.payoutDateReal,
    })
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, interest_only_months: 120 }))).toEqual({
      interest_only_months: M.interestOnlyTerm,
    })
    expect(refused(checkLoanCreate({ ...LOAN, ...BANK, interest_only_months: 2.5 }))).toEqual({
      interest_only_months: M.interestOnly,
    })
  })
})

describe('an edit of the bank terms', () => {
  const stored = { ...LOAN, ...BANK, bank_rounding: 1, rate_periods: [] }

  it('writes only what changes', () => {
    expect(checkLoanEdit({ ...LOAN, ...BANK }, stored)).toEqual({ ok: true, value: {} })
    expect(checkLoanEdit({ ...BANK, residual_amount: 25000 }, stored)).toEqual({
      ok: true,
      value: { residual_amount: 25000 },
    })
  })

  it('reads a loan stored before the bank terms as having none', () => {
    const older = { ...LOAN }
    expect(
      checkLoanEdit(
        {
          ...LOAN,
          repayment_type: null,
          residual_amount: null,
          interest_method: null,
          bank_rounding: null,
          payout_date: null,
          interest_only_months: null,
        },
        older
      )
    ).toEqual({ ok: true, value: {} })
  })

  it('checks a pair again when either side changes: a smaller loan than its residual is refused', () => {
    expect(refused(checkLoanEdit({ principal: 20000 }, stored))).toEqual({
      residual_amount: M.residualBelow,
    })
    expect(refused(checkLoanEdit({ start_date: '2027-01-01' }, stored))).toEqual({
      payout_date: M.payoutAfterStart,
    })
    expect(refused(checkLoanEdit({ term_months: 6 }, stored))).toEqual({
      interest_only_months: M.interestOnlyTerm,
    })
  })

  it('clears the residual when the type moves to one that takes none', () => {
    expect(checkLoanEdit({ repayment_type: 'annuity' }, stored)).toEqual({
      ok: true,
      value: { repayment_type: 'annuity', residual_amount: null },
    })
    expect(checkLoanEdit({ repayment_type: null }, stored)).toEqual({
      ok: true,
      value: { repayment_type: null, residual_amount: null },
    })
  })

  it('leaves an edit that changes none of them alone, whatever the loan holds', () => {
    const odd = { ...stored, residual_amount: 500000 }
    expect(checkLoanEdit({ name: 'Flat in town' }, odd)).toEqual({
      ok: true,
      value: { name: 'Flat in town' },
    })
  })
})

describe('the day of an extra payment', () => {
  it('goes with the last payment due on or before it, whatever month is sent', () => {
    expect(
      checkExtraPaymentCreate(
        { month: 9, amount: 5000, note: '', paid_on: '2027-03-27' },
        120,
        '2027-02-15'
      )
    ).toEqual({ ok: true, value: { month: 2, amount: 5000, note: '', paid_on: '2027-03-27' } })
    expect(
      checkExtraPaymentCreate({ amount: 5000, paid_on: '2027-02-15' }, 120, '2027-02-15')
    ).toMatchObject({ ok: true, value: { month: 1 } })
  })

  it('stores none when sent empty, and goes by the month then', () => {
    expect(
      checkExtraPaymentCreate({ month: 4, amount: 10, paid_on: '' }, 120, '2027-02-15')
    ).toEqual({ ok: true, value: { month: 4, amount: 10, note: '', paid_on: null } })
  })

  it("refuses a day outside the loan's payments, naming them", () => {
    const words = paidOnRangeMessage('2027-02-15', '2037-01-15')
    expect(words).toBe(
      "Choose a day from 15 Feb 2027 to 15 Jan 2037, the loan's first and last payment."
    )
    for (const paid_on of ['2027-02-14', '2037-01-16']) {
      expect(
        refused(checkExtraPaymentCreate({ amount: 10, paid_on }, 120, '2027-02-15')),
        paid_on
      ).toEqual({ paid_on: words })
    }
    expect(
      refused(checkExtraPaymentCreate({ amount: 10, paid_on: '27.03.2027' }, 120, '2027-02-15'))
    ).toEqual({ paid_on: M.paidOnReal })
    expect(refused(checkExtraPaymentCreate({ amount: 10, paid_on: '2027-03-27' }, 120))).toEqual({
      paid_on: M.paidOnUnknown,
    })
  })

  it('works the month out again from a changed day, and from a kept one', () => {
    const saved = { id: 3, month: 2, amount: 5000, note: '', paid_on: '2027-03-27' }
    expect(
      checkExtraPaymentEdit({ ...saved, paid_on: '2027-05-02' }, saved, 120, '2027-02-15')
    ).toEqual({ ok: true, value: { paid_on: '2027-05-02', month: 3 } })
    // The first payment moved a month later: the same day now comes after payment 1.
    expect(checkExtraPaymentEdit({ amount: 5000 }, saved, 120, '2027-03-15')).toEqual({
      ok: true,
      value: { month: 1 },
    })
    expect(checkExtraPaymentEdit({ ...saved, month: 7 }, saved, 120, '2027-02-15')).toEqual({
      ok: true,
      value: {},
    })
  })

  it('goes by the month again once its day is taken off', () => {
    const saved = { id: 3, month: 2, amount: 5000, note: '', paid_on: '2027-03-27' }
    expect(
      checkExtraPaymentEdit({ ...saved, paid_on: null, month: 5 }, saved, 120, '2027-02-15')
    ).toEqual({ ok: true, value: { paid_on: null, month: 5 } })
  })
})
