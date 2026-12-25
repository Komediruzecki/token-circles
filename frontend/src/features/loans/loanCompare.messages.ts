/**
 * Compare: LoanCompare.tsx and its chart (LoanBalanceChart.tsx). The sentence that says what a what-if
 * changes, and the names of the what-ifs, are in loanCopy.messages.ts.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  paidOff: 'This loan is paid off, so there is nothing left to compare.',
  onePaymentLeft: 'Only the last payment is left, so there is nothing left to compare.',

  // Picking a what-if.
  whatIf: 'What if',
  moreEachMonth: 'More each month',
  payEachMonth: 'Pay each month',
  amount: 'Amount',
  when: 'When',
  every: 'Every',
  done: 'Done',
  rateFromNext: 'Rate from the next payment',
  lowerBy: 'Lower by {amount}',
  raiseBy: 'Raise by {amount}',
  suggested: 'Suggested amounts',
  extrasDo: 'What the extra payments do',
  useAsA: 'Use as A',
  backToPlan: 'Back to as planned',
  pickAgainstPlan: 'Pick a what-if above to compare it with your loan as planned.',
  pickAgainstA: 'Pick a what-if above to compare it with A.',

  // The two sides.
  asPlanned: 'As planned',
  asItStands: 'Your loan as it stands',
  withSaved: plural({
    one: 'With your saved extra payment',
    other: 'With your {n} saved extra payments',
  }),
  soonerByMore: 'Finish sooner, by paying more each month',
  movesWithRate: 'The installment changes with the rate',
  /** What a screen reader calls a side: "A: As planned, Your loan as it stands". */
  side: '{title}, {mode}',
  sideLettered: '{letter}: {title}, {mode}',
  doneIn: 'Done in',
  never: 'Never',
  sameEnd: 'same end date',
  installmentNow: 'Installment now',
  plusExtra: 'plus {amount} extra a month',
  installmentThen: 'then {amount} from {when}',
  installmentMoves: select({
    falls: 'falls to {amount} by {when}',
    rises: 'rises to {amount} by {when}',
  }),
  totalInterest: 'Total interest',
  interestSaved: 'Interest saved',
  extraInterest: 'Extra interest',
  paidExtra: 'Paid extra',

  // The loan as planned, before a what-if is picked.
  plannedNever:
    'As planned this loan is never repaid: the installment no longer covers the interest.',
  plannedDone: 'As planned the loan is done in {when}, with {interest} paid in interest.',

  // The chart.
  owedPlanned: 'What is still owed each month, as planned.',
  owedModes: 'What is still owed each month, finishing sooner against paying less each month.',
  owedAgainstPlan: 'What is still owed each month: A (as planned) against B ({b}).',
  owedAgainstA: 'What is still owed each month: A ({a}) against B ({b}).',
  chart: 'Balance owed over time',
  lettered: '{letter}, {title}',
  lineNever: '{name}: never repaid.',
  lineRepaid: '{name}: repaid in {when}.',
  /** Beside a line's end. */
  endNever: '{name}: never repaid',
  endRepaid: '{name}: {when}',
  /** One line for each mode, above the page's bottom edge: "Finish sooner: €1,200 less interest". */
  modeDifference: '{mode}: {difference}',
} as const

export type LoanCompareMessages = typeof EN
export const LOAN_COMPARE = /* @__PURE__ */ defineCopy('i18n:loan-compare', EN)
