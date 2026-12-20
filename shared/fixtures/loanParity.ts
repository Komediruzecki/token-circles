import type { LoanInput } from '../loanSchedule';

/**
 * Test data, not app code: one loan that both runtimes' tests store through their own API and
 * calculate through their own `POST /api/loans/:id/calculate`, the Worker's in
 * worker/test/loans-calculate.test.ts and the local-first one in
 * frontend/src/core/storage/__tests__/localHandlers.loans.test.ts. Each must answer exactly
 * `calculateLoan(PARITY_LOAN)`, which makes the two answers the same schedule and summary.
 *
 * It has what the two used to handle differently or not at all: a base rate that has to cover the
 * months outside the rate period (before it and after it ends), a start on the 31st, two extra
 * payments in the same month with notes, and one more extra payment on its own.
 */
export const PARITY_LOAN = {
  principal: 25000,
  interest_rate: 4.5,
  start_date: '2025-01-31',
  term_months: 48,
  rate_periods: [{ rate: 6.25, start_month: 13, end_month: 30 }],
  prepayments: [
    { month: 6, amount: 1500, note: 'bonus' },
    { month: 6, amount: 500, note: 'gift' },
    { month: 20, amount: 3000, note: '' },
  ],
} satisfies LoanInput;

/**
 * Test data, not app code: a loan that follows its bank (shared/loanSchedule.ts, "A loan that
 * follows its bank") with every rule at once. Invented: 180,000 with 54,000 left for the last
 * installment, 3.10 % to 3.85 % from payment 61, paid out on 8 February 2027 with the first
 * payment on 15 March 2027, three months of interest only, a 15,000 extra payment on 23 July 2029
 * that finishes sooner, and 2,500 more with payment 90. frontend/src/core/__tests__/
 * loanScheduleBank.test.ts checks its schedule against an independent reference; both runtimes
 * store it through their API and must calculate it to exactly `calculateLoan(BANK_PARITY_LOAN)`
 * (shared/contract/scenarios/loans.ts).
 */
export const BANK_PARITY_LOAN = {
  principal: 180000,
  interest_rate: 3.1,
  start_date: '2027-03-15',
  term_months: 240,
  repayment_type: 'annuity_residual',
  residual_amount: 54000,
  interest_method: 'proportional',
  bank_rounding: 1,
  payout_date: '2027-02-08',
  interest_only_months: 3,
  rate_periods: [{ rate: 3.85, start_month: 61, end_month: null }],
  prepayments: [
    { month: 29, amount: 15000, note: 'bonus', paid_on: '2029-07-23' },
    { month: 90, amount: 2500, note: '', paid_on: null },
  ],
} satisfies LoanInput;
