/**
 * The Costs tab: LoanCosts.tsx and its two forms, an insurance policy and a one-off fee (costForms.ts).
 * What the "i"s say is in loanCost.messages.ts.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'What the loan costs',
  never: 'This loan is never repaid as it stands, so it has no total and no effective rate.',
  installments: 'Installments',
  extras: 'Extra payments',
  interim: 'Interim interest',
  insurance: 'Insurance',
  fees: 'Fees',
  total: 'Total paid',
  totalAbout: 'What the total is made of',
  credit: 'Cost of credit',
  fromPayout: 'Effective rate from the payout',
  fromPayoutAbout: 'How the effective rate from the payout is worked out',
  fromToday: 'Effective rate from today',
  fromTodayAbout: 'What the effective rate from today counts',
  withoutExtras: 'Rate without extra payments',
  withoutExtrasAbout: 'What the rate without extra payments counts',

  // What each extra payment saves.
  savings: 'What each extra payment saves',
  noExtras: 'No extra payments saved on this loan.',
  extra: '{amount} on {day}',
  extraAbout: 'What the extra payment on {day} saves',
  ends: 'Ends',
  sooner: plural({ one: '{n} month sooner', other: '{n} months sooner' }),
  interestSaved: 'Interest saved',
  insuranceSaved: 'Insurance saved',
  net: 'Net saving',

  // Insurance and fees: the lists, and a form each.
  renewsAndStops: 'Renews {day}. Stops when the loan is repaid.',
  renewsAndRuns: "Renews {day}. Runs to the loan's planned end.",
  aYear: '{amount} a year',
  change: 'Change',
  remove: 'Remove',
  changePolicy: 'Change {name}',
  removePolicy: 'Remove {name}',
  removePolicyAsk: 'Remove {name}, {amount} a year?',
  changeFee: 'Change the fee of {amount} on {day}',
  removeFee: 'Remove the fee of {amount} on {day}',
  removeFeeAsk: 'Remove the fee of {amount} on {day}?',
  removed: select({ policy: 'Insurance policy removed', fee: 'Fee removed' }),
  alreadyRemoved: select({
    policy: 'That policy was already removed.',
    fee: 'That fee was already removed.',
  }),
  notRemoved: select({
    policy: "Couldn't remove the insurance policy. Try again.",
    fee: "Couldn't remove the fee. Try again.",
  }),
  someoneElses: 'This loan belongs to {name}. Switch to {name} to change its insurance and fees.',
  policy: 'Policy',
  policyPlaceholder: 'Property insurance',
  premium: 'Yearly premium',
  renewsOn: 'Renews on',
  stopsWithLoan: 'Stops when the loan is repaid',
  paidOn: 'Paid on',
  amount: 'Amount',
  note: 'Note (optional)',
  notePlaceholder: 'Paperwork for the extra payment',
  adding: 'Adding…',
  saveChanges: 'Save changes',
  addPolicy: 'Add policy',
  addFee: 'Add fee',
  policyAdded: 'Added "{name}" to "{loan}".',
  policyChanged: 'Saved your changes to "{name}".',
  policyNotSaved: "Couldn't save the insurance policy. Try again.",
  feeAdded: 'Added a fee of {amount} to "{loan}".',
  feeChanged: 'Saved your changes to the fee.',
  feeNotSaved: "Couldn't save the fee. Try again.",
} as const

export type LoanCostsTabMessages = typeof EN
export const LOAN_COSTS_TAB = /* @__PURE__ */ defineCopy('i18n:loan-costs-tab', EN)
