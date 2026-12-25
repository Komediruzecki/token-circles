/**
 * Why an insurance policy or a fee of a loan is refused, in both runtimes (loanCostSchema.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  policyName: 'Name the policy, like Property insurance.',
  // POLICY_NAME_MAX.
  policyNameLength: 'Keep the name to 100 characters or fewer.',
  premium: 'Enter the yearly premium.',
  premiumNumber: 'Enter the premium as a number, like 240.',
  premiumCents: 'Use at most two decimal places, like 240.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountMax: 'Enter an amount below one trillion.',
  renewal: 'Choose a day it renews on.',
  dateReal: 'Enter a real date, written like 2026-03-15.',
  untilLoanEnd: 'Say yes or no to stopping it when the loan is repaid.',
  feeDate: 'Choose the day the fee was paid.',
  fee: 'Enter the fee.',
  feeNumber: 'Enter the fee as a number, like 50.',
  feeCents: 'Use at most two decimal places, like 50.25.',
  note: 'Write the note as text.',
} as const;

export type LoanCostSchemaMessages = typeof EN;
export const LOAN_COST_MESSAGES = /* @__PURE__ */ defineCopy('i18n:loan-cost-schema', EN);
