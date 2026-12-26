/** Add a loan, or change one: LoanForm.tsx and its lines (RateLine.tsx, LoanBankLines.tsx), its form (loanForm.ts). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  edit: 'Edit {name}',
  addALoan: 'Add a loan',

  name: 'Name',
  borrowed: 'Amount borrowed',
  rate: 'Interest rate',
  term: 'Term',
  /** After the number of a term, and of the months that only pay interest: "84 months". */
  months: plural({ one: 'month', other: 'months' }),
  /** After that, when it is whole years: "84 months (7 years)". */
  years: plural({ one: '({n} year)', other: '({n} years)' }),
  firstDue: 'First payment due',
  earliestFound: 'The earliest payment found is {day}.',

  // Rate periods.
  /** Its button: one more rate. */
  rateChange: 'Rate change',
  newRate: 'New rate',
  periodsInfo:
    'A different rate for some of the payments, such as a fixed rate that ends. Leave the last payment empty to keep the rate to the end. A rate from 1 Mar is charged on the interest from that day, so the first installment at the new rate is the one due 1 Apr.',
  /** What its button reads until they are here. */
  periodsLoading: 'Loading its rate changes…',
  periodsNotLoaded: "This loan's rate changes did not load. Saving keeps them as they are.",
  fromPayment: 'From payment',
  toPayment: 'To payment',
  /** Under "To payment" while it is empty. */
  toTheEnd: 'To the end of the loan.',
  removePeriod: 'Remove this rate',
  dueFrom: 'Due {day}, on interest from {from}.',
  dueLast: 'Due {day}, the last at this rate.',

  property: 'Property',
  noProperty: 'None',
  countsInNetWorth: 'Counts in net worth',
  /** Under the switch: the property the loan is on, and its other loans. */
  countsWithIt: '{names} with it',

  // Match my bank to the cent.
  matchBank: 'Match my bank to the cent',
  type: 'Loan type',
  typeInfo:
    "Named at the top of your bank's repayment plan: annuity, annuity with a residual value, or equal principal. Equal principal repays the same principal each month, so its installments fall.",
  types: select({
    unset: "Not set: the app's own estimate",
    annuity: 'Annuity: equal installments',
    annuity_residual: 'Annuity with a residual value',
    equal_principal: 'Equal principal',
  }),
  residual: 'Residual value',
  residualInfo: 'What the last installment repays on top. The plan lists it as the residual value.',
  payout: 'Payout date',
  payoutInfo:
    'The day the bank paid the loan out. Interest up to the first installment period is charged once, as interim interest.',
  interestOnly: 'Interest only at first',
  interestOnlyInfo:
    'Months at the start when you pay only interest. The plan shows them with no principal.',
  monthlyRate: 'Monthly rate',
  monthlyRateInfo:
    'The plan names its monthly rate proportional or conformal. Most are proportional: the yearly rate divided by 12, cut to 8 decimals.',
  proportional: 'Proportional: yearly rate / 12',
  conformal: 'Conformal: compounded monthly',
  rounding: 'Round each month to the cent',
  roundingInfo:
    "Interest, on all you owe with the residual, and each installment are rounded before the next month is worked out. Leave it on to match a bank's plan.",
  differs:
    "Where your plan can still differ: fees the bank adds to an installment, a variable rate that resets on dates the app doesn't know, or a payment made late. Equal principal and the conformal rate follow the textbook rule and haven't been checked against a bank's plan yet.",
  anotherType: 'Another type, or a plan that differs?',
  tellUs: 'Tell us',
  tellUsWhat:
    "Tell us what your bank calls the loan, and what its plan shows that this form can't take or where its figures differ from these. We'll write back to your email.",

  added: 'Added "{name}" to your loans.',
  changed: 'Saved your changes to "{name}".',
  notSaved: "Couldn't save the loan. Try again.",
} as const

export type LoanFormMessages = typeof EN
export const LOAN_FORM = /* @__PURE__ */ defineCopy('i18n:loan-form', EN)
