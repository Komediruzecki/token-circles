/**
 * Loans saved before the bank's rules existed calculate exactly as they did, to the last bit.
 *
 * Every loan here has none of the fields that bring the bank's arithmetic in (repayment type,
 * residual, interest method, bank rounding, payout date, interest-only months, a date on an extra
 * payment). Each hash is SHA-256 of what the engine answered for the loan on f4dd0570, the commit
 * before those fields: `calculateLoan`, the rows and `neverPaysOffFrom` of `amortizeLoan`,
 * `loanStatus` on two days, and what the Compare tab reads (`runScenario`, `templateOptions`,
 * `monthlyExtraToFinishBy`). JSON.stringify writes every number in its shortest exact form, so the
 * same hash is the same numbers, bit for bit.
 *
 * Run with PRINT_LEGACY_HASHES=1 to print the hashes instead of checking them.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { PARITY_LOAN } from '../../../../shared/fixtures/loanParity'
import {
  monthlyExtraToFinishBy,
  runScenario,
  templateOptions,
} from '../../../../shared/loanScenarios'
import { amortizeLoan, calculateLoan, loanStatus } from '../../../../shared/loanSchedule'
import type { LoanInput } from '../../../../shared/loanSchedule'

const base: LoanInput = {
  principal: 100000,
  interest_rate: 5,
  start_date: '2026-01-01',
  term_months: 120,
}

const LOANS: Record<string, LoanInput> = {
  plain: base,
  parity: PARITY_LOAN,
  'interest-free': { ...base, interest_rate: 0, term_months: 36 },
  'one month': { ...base, principal: 1200, term_months: 1 },
  'thirty years with periods': {
    principal: 250000,
    interest_rate: 3.2,
    start_date: '2025-08-31',
    term_months: 360,
    rate_periods: [
      { rate: 2.1, start_month: 1, end_month: 60 },
      { rate: 4.75, start_month: 61, end_month: 120 },
      { rate: 3.9, start_month: 121, end_month: null },
    ],
  },
  'overlapping periods': {
    ...base,
    rate_periods: [
      { rate: 6, start_month: 13, end_month: 48 },
      { rate: 7.5, start_month: 25, end_month: 36 },
      { rate: 4, start_month: 25, end_month: 30 },
    ],
  },
  'extras, both modes': {
    ...base,
    prepayments: [
      { month: 6, amount: 5000, note: 'bonus' },
      { month: 6, amount: 1000, note: 'gift', mode: 'lower' },
      { month: 30, amount: 7500, mode: 'lower' },
      { month: 200, amount: 100 },
    ],
  },
  'repeating extras': {
    ...base,
    extra_rules: [
      { amount: 150, every_months: 1, from_month: 3, to_month: 40 },
      { amount: 2000, every_months: 12, from_month: 12, mode: 'lower', note: 'yearly' },
    ],
  },
  'keep installment': {
    ...base,
    on_rate_change: 'keep-installment',
    rate_periods: [{ rate: 3.5, start_month: 25, end_month: 72 }],
    prepayments: [{ month: 40, amount: 4000, mode: 'lower' }],
  },
  'never repaid': {
    ...base,
    on_rate_change: 'keep-installment',
    rate_periods: [{ rate: 18, start_month: 13 }],
  },
  'paid off by an extra payment': {
    ...base,
    principal: 20000,
    term_months: 60,
    prepayments: [{ month: 24, amount: 50000, note: 'sold the car' }],
  },
  'unreadable start date': { ...base, start_date: 'soon', term_months: 24 },
  'start on the 31st': { ...base, start_date: '2027-01-31', term_months: 26 },
}

/**
 * `loanStatus` with the fields it had on f4dd0570. `current_rate` came later (the rate charged from
 * the day on, loanSchedule.test.ts checks it); left out, the hash still compares the same numbers.
 */
function statusThen(loan: LoanInput, day: string) {
  const { current_rate: _later, ...then } = loanStatus(loan, day)
  return then
}

/** Everything the app reads off the engine for one loan, as one string. */
function answered(loan: LoanInput): string {
  const { rows, neverPaysOffFrom } = amortizeLoan(loan)
  return JSON.stringify({
    calculation: calculateLoan(loan),
    rows,
    neverPaysOffFrom,
    statusEarly: statusThen(loan, '2026-06-15'),
    statusLate: statusThen(loan, '2031-02-01'),
    scenario: runScenario(loan, 7),
    templates: templateOptions(loan, 7),
    finishBy: monthlyExtraToFinishBy(loan, 7, 60, 50),
  })
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

/** Printed on f4dd0570, before the bank's rules. */
const LEGACY: Record<string, string> = {
  plain: '6fd20c0baae45edaee18c34767ebf5059729ec2be3164eee6c9428ed5fa04361',
  parity: '6c66d13f4439cd36b3396973e4aad52b324abf4a372a2a7ef8dade9de99fcd89',
  'interest-free': '9a305cdaf6ac0ba1cc4feae85eb1ce2c9e97183685b75d81394eefea61c59ac4',
  'one month': '4733f2aabe81156413456a4ca4f5720b6913f2ca245d601010d797a90ee90a63',
  'thirty years with periods': '642d0702754b804b908622dcc2b1d906ab38a672d0a1b2810ccbb5f3cbd3e53c',
  'overlapping periods': 'b53c4aace459e9a5f8b785997aac0fcd26f15e07a09a729dbfd413840d886fab',
  'extras, both modes': '617e9213ec4e1e38212e0bdad7fd6ed021fff634d8c025abc4d2f45fa7ee4946',
  'repeating extras': 'af6b7cc5cb98acd7f3acf2fc974c19496bd1f468b1d59202bdb4386a4b5f776f',
  'keep installment': 'fc8f081fffe2007ee577d8c19fe330bc90334459ac4867b3d88c8d4c27e8e915',
  'never repaid': '744bc672de32048d45135fd08c7020537a0da76ed82f38e949ae7439b6aa1e57',
  'paid off by an extra payment':
    '420748615d8649fa1c4e3a8253d7525c8284d98568aa28e4a1e3a5c05a158fe3',
  'unreadable start date': '64968874c15e7dc1e5c90d63baeee7e63446c1ff7525b0397f3d57308264a422',
  'start on the 31st': 'bbceb45757fe78f6b6d2ccd2c7fca4a7926b8f3ddddbd9fa6c9ad567277f6739',
}

describe('loans without the bank fields', () => {
  if (process.env.PRINT_LEGACY_HASHES) {
    it('prints the hashes', () => {
      const printed = Object.fromEntries(
        Object.entries(LOANS).map(([name, loan]) => [name, hash(answered(loan))])
      )
      console.info(JSON.stringify(printed, null, 2))
      expect(Object.keys(printed)).toHaveLength(Object.keys(LOANS).length)
    })
    return
  }
  for (const [name, loan] of Object.entries(LOANS)) {
    it(`calculate as they did before the bank's rules: ${name}`, () => {
      expect(hash(answered(loan))).toBe(LEGACY[name])
    })
  }

  // As both runtimes store a loan saved without them: every field there, and empty.
  for (const [name, loan] of Object.entries(LOANS)) {
    it(`calculate the same with every bank field stored empty: ${name}`, () => {
      const stored = {
        ...loan,
        repayment_type: null,
        residual_amount: null,
        interest_method: null,
        bank_rounding: null,
        payout_date: null,
        interest_only_months: null,
        prepayments: (loan.prepayments ?? []).map((p) => ({ ...p, paid_on: null })),
      } as LoanInput
      expect(hash(answered(stored))).toBe(LEGACY[name])
    })
  }
})
