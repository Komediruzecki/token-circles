/**
 * Why a loan, one of its rate periods or an extra payment is refused, in both runtimes (loanSchema.ts):
 * a form shows it under the field, a summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the loan a name.',
  // LOAN_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  principal: 'Enter the amount you borrowed.',
  principalNumber: 'Enter the amount as a number, like 15000.',
  amountPositive: 'Enter an amount more than zero.',
  principalCents: 'Use at most two decimal places, like 15000.50.',
  amountMax: 'Enter an amount below one trillion.',
  rate: 'Enter the interest rate, or 0 for an interest-free loan.',
  rateNumber: 'Enter the rate as a number, like 4.5.',
  // LOAN_RATE_MAX.
  rateRange: 'Enter a rate from 0 to 100.',
  term: 'Enter the term in months, like 60.',
  // MAX_TERM_MONTHS.
  termRange: 'Enter a whole number of months from 1 to 1200.',
  startDate: 'Choose the date the first payment is due.',
  startDateReal: 'Enter a real date, written like 2026-03-15.',
  ratePeriods: 'Send the rate periods as a list.',
  periodRate: 'Enter the rate for these payments.',
  extraMonth: 'Choose which payment the extra payment goes with.',
  extraAmount: 'Enter the amount of the extra payment.',
  extraAmountNumber: 'Enter the amount as a number, like 1000.',
  extraAmountCents: 'Use at most two decimal places, like 1000.50.',
  note: 'Write the note as text.',
  repaymentType: 'Choose the loan type from the list.',
  residual: 'Enter the residual value: what the last installment repays on top.',
  residualNumber: 'Enter the residual value as a number, like 30000.',
  residualCents: 'Use at most two decimal places, like 30000.50.',
  residualBelow: 'Keep the residual value below the amount borrowed.',
  interestMethod: 'Choose how the bank turns the yearly rate into a monthly one.',
  bankRounding: 'Say yes or no to rounding like the bank.',
  payoutDateReal: 'Enter a real date, written like 2026-03-15.',
  payoutAfterStart: 'Choose a payout day on or before the first payment is due.',
  interestOnly: 'Enter a whole number of months, like 6, or leave it empty for none.',
  interestOnlyTerm: 'Keep the interest-only months below the term.',
  paidOnReal: 'Enter a real date, written like 2026-03-15, or leave it empty.',
  paidOnUnknown: "This loan's first payment date cannot be read, so there is no day to count from.",
  inNetWorth: 'Say yes or no to counting the loan in net worth.',
  propertyAccount: 'Choose one of your property accounts, or none.',

  periodStart: 'Enter a payment from 1 to {last}.',
  periodEnd: 'Enter a payment from {first} to {last}, or leave it empty for the end of the loan.',
  paidOnRange: "Choose a day from {first} to {last}, the loan's first and last payment.",
} as const;

export type LoanSchemaMessages = typeof EN;
export const LOAN_MESSAGES = /* @__PURE__ */ defineCopy('i18n:loan-schema', EN);
