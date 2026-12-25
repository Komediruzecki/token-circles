/**
 * What a loan costs, its effective rate and what each extra payment saves, each sum said with what it is
 * made of, for the "i" beside it on the Costs tab (loanCostCopy.ts).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // The total paid.
  total: 'Total paid: {amount}',
  installments: plural({
    one: 'Installments: {amount}, {n} payment up to {day}, interest included.',
    other: 'Installments: {amount}, {n} payments up to {day}, interest included.',
  }),
  extras: 'Extra payments: {amount}.',
  interim: 'Interim interest: {amount}.',
  insurance: plural({
    one: 'Insurance: {amount}, {n} premium: {policies}.',
    other: 'Insurance: {amount}, {n} premiums: {policies}.',
  }),
  /** One policy's premiums, "Life 10 × €180.00". */
  premiums: plural({ other: '{policy} {n} × {amount}' }),
  noInsurance: 'Insurance: none added.',
  fees: 'Fees: {amount}.',
  noFees: 'Fees: none added.',
  cost: 'Less the {principal} borrowed, the loan costs {cost}.',

  // The effective rates.
  fromPayout: 'Effective rate from the payout: {rate}',
  noFromPayout: 'Effective rate from the payout: none',
  fromPayoutIs:
    'The yearly rate at which the {principal} paid out on {day} equals all that is paid back, each amount counted on its date: installments, extra payments, interim interest, insurance and fees.',
  countedInYears:
    'Time is counted in years: a month is 1/12 of one, and the days of a part month count at 30.42 to the month, as EU Directive 2014/17/EU sets it.',
  fromToday: 'Effective rate from today: {rate}',
  noFromToday: 'Effective rate from today: none',
  nothingLeft: 'Nothing is left to pay on this loan, so there is no rate from today.',
  banksPrint:
    "Banks print this rate on each new repayment plan, so it's the one to compare with your latest plan.",
  fromTodayIs:
    'It starts from the {owed} owed on {day} and counts every payment after that day: installments, planned extra payments, insurance and fees.',
  withoutExtras: 'Rate without extra payments: {rate}',
  noWithoutExtras: 'Rate without extra payments: none',
  withoutExtrasIs:
    'The effective rate from the payout of the same loan with none of its extra payments, and none of the fees paid for them.',
  withoutExtrasKeeps:
    'Everything else stays in: its rate changes, interim interest, insurance and its other fees.',

  // What one extra payment saves.
  extra: 'Extra payment of {amount} on {day}',
  extraSaves: 'Extra payment of {amount} on {day}: {net} saved',
  neverRepaid: 'The loan is never repaid, with or without it, so nothing can be said to be saved.',
  sameMonth:
    'Without it the last payment would be on {without}, with {interestWithout} of interest. With it, {with} and {interestWith}: the same month, {saved} less interest.',
  sooner: plural({
    one: 'Without it the last payment would be on {without}, with {interestWithout} of interest. With it, {with} and {interestWith}: {n} month sooner, {saved} less interest.',
    other:
      'Without it the last payment would be on {without}, with {interestWithout} of interest. With it, {with} and {interestWith}: {n} months sooner, {saved} less interest.',
  }),
  premiumsStop: plural({
    one: 'Insurance that stops with the loan: {n} premium no longer paid ({premiums}).',
    other: 'Insurance that stops with the loan: {n} premiums no longer paid ({premiums}).',
  }),
  premium: '{policy} {amount}, {day}',
  noPremiumsStop:
    'No insurance premium is saved: none stops with the loan before its old last payment.',
  feesForIt: 'Fees for it: {amount} ({fees}).',
  noFeesForIt: 'Fees for it: none in its installment period.',
  net: 'Net: {interest} + {insurance} − {fees} = {net}.',
  onItsOwn:
    "Each extra payment is compared on its own, so these rows don't add up exactly to all of them together.",
} as const

export type LoanCostMessages = typeof EN
export const LOAN_COST = /* @__PURE__ */ defineCopy('i18n:loan-cost', EN)
