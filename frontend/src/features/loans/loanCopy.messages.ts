/**
 * The words of the Loans page's comparison and of the chart under a card (loanCopy.ts). A month in a
 * sentence is "October 2034", or `monthNumber` for a loan whose dates cannot be read.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  monthNumber: 'month {n}',
  monthNumberAlone: 'Month {n}',

  template: select({
    'more-each-month': 'A bit more each month',
    'round-up': 'Round the installment up',
    'one-payment': 'One-off payment',
    'yearly-bonus': 'Yearly bonus',
    'extra-installment': 'One extra installment a year',
    'done-by': 'Done by a date',
    'rate-change': 'Rate change',
  }),
  mode: select({
    shorten: 'Finish sooner',
    lower: 'Pay less each month',
    both: 'Compare both modes',
  }),

  // How long: sooner, later or from now. A whole number of years is said in years.
  soonerMonths: plural({ one: 'a month sooner', other: '{n} months sooner' }),
  soonerYears: plural({ one: 'a year sooner', other: '{n} years sooner' }),
  laterMonths: plural({ one: 'a month later', other: '{n} months later' }),
  laterYears: plural({ one: 'a year later', other: '{n} years later' }),
  nextPayment: 'with the next payment',
  inMonths: plural({ one: 'in a month', other: 'in {n} months' }),
  inYears: plural({ one: 'in a year', other: 'in {n} years' }),
  pointsHigher: plural({ one: '{n} point higher', other: '{n} points higher' }),
  pointsLower: plural({ one: '{n} point lower', other: '{n} points lower' }),

  // A what-if in a few words, over its column.
  moreEachMonth: '{amount} more each month',
  roundUp: '{amount} a month',
  roundUpFrom: '{amount} a month instead of {installment}',
  onceNext: '{amount} with the next payment',
  onceInMonths: plural({ one: '{amount} in a month', other: '{amount} in {n} months' }),
  onceInYears: plural({ one: '{amount} in a year', other: '{amount} in {n} years' }),
  bonus: '{amount} every {month}',
  extraInstallment: 'One more installment every {month}',
  doneMonths: plural({ one: 'Done a month sooner', other: 'Done {n} months sooner' }),
  doneYears: plural({ one: 'Done a year sooner', other: 'Done {n} years sooner' }),
  rateHigher: plural({ one: 'Rate {n} point higher', other: 'Rate {n} points higher' }),
  rateLower: plural({ one: 'Rate {n} point lower', other: 'Rate {n} points lower' }),

  // What a what-if changes.
  roundUpAddsNothing:
    '{target} a month does not go over the {installment} installment, so nothing extra goes to the loan.',
  neverFrom:
    'From {when} the installment no longer covers the interest, so this loan would never be repaid.',
  neverAtRate:
    'At {rate} from {when} the installment no longer covers the interest, so this loan would never be repaid.',
  rescued: select({
    planned: 'As planned this loan is never repaid. With this change it is, in {when}.',
    pinned: 'As pinned this loan is never repaid. With this change it is, in {when}.',
  }),
  changesNothing: 'This changes nothing: the loan is repaid before it would make a difference.',
  paysExtra: select({
    same: 'You pay {extra} extra and about the same interest.',
    less: 'You pay {extra} extra and {interest} less interest.',
    more: 'You pay {extra} extra and {interest} more interest.',
  }),
  paysLessExtra: select({
    same: 'You pay {extra} less in extra payments and about the same interest.',
    less: 'You pay {extra} less in extra payments and {interest} less interest.',
    more: 'You pay {extra} less in extra payments and {interest} more interest.',
  }),
  pays: select({
    same: 'You pay about the same interest.',
    less: 'You pay {interest} less interest.',
    more: 'You pay {interest} more interest.',
  }),
  doneInMonthsSooner: plural({
    one: 'Done in {when}, a month sooner.',
    other: 'Done in {when}, {n} months sooner.',
  }),
  doneInYearsSooner: plural({
    one: 'Done in {when}, a year sooner.',
    other: 'Done in {when}, {n} years sooner.',
  }),
  doneInMonthsLater: plural({
    one: 'Done in {when}, a month later.',
    other: 'Done in {when}, {n} months later.',
  }),
  doneInYearsLater: plural({
    one: 'Done in {when}, a year later.',
    other: 'Done in {when}, {n} years later.',
  }),
  installmentIs: 'From {when} the installment is {now} instead of {before}.',
  installmentMoves: select({
    falls: 'From {when} the installment falls with each extra payment, to {last} by {lastWhen}.',
    rises: 'From {when} the installment rises with each extra payment, to {last} by {lastWhen}.',
  }),

  // Finish sooner beside Pay less each month.
  neitherRepaid: 'With this change the loan would never be repaid, in either mode.',
  neitherChanges:
    'Neither mode changes anything: the loan is repaid before the extra payments would.',
  soonerSaves: 'Finishing sooner saves {interest} more interest and ends in {when}.',
  soonerSame: 'Finishing sooner ends in {when}, for about the same interest.',
  lowerFrees: 'Paying less each month frees {amount} a month from {when}.',
  lowerFreesMore:
    'Paying less each month frees a little more with each extra payment, {amount} a month by {when}.',

  // The difference in one short line.
  neverRepaid: 'Never repaid',
  repaidBy: 'Repaid by {when}',
  aMonth: '{amount} a month',
  interest: select({ less: '{amount} less interest', more: '{amount} more interest' }),
  noChange: 'No change',

  // Above the chart under a card.
  noPayments: 'This loan has no payments to show.',
  chartStops:
    'From payment {n} the installment no longer covers the interest, so this loan is never repaid. The chart stops there.',
  undated: plural({
    one: '{n} payment as planned. The start date cannot be read, so the chart counts payments instead of months.',
    other:
      '{n} payments as planned. The start date cannot be read, so the chart counts payments instead of months.',
  }),
  paidOff: plural({
    one: 'The one payment is made. Paid off in {last}.',
    other: 'All {n} payments made. Paid off in {last}.',
  }),
  paidOffWithExtra: plural({
    one: 'The one payment is made, and {extra} paid extra. Paid off in {last}.',
    other: 'All {n} payments made, and {extra} paid extra. Paid off in {last}.',
  }),
  oneDue: 'The one payment is due in {last}.',
  noneMade: 'The first payment is due in {first} and the last in {last}.',
  someMade: plural({ other: '{made} of {n} payments made. The last is due in {last}.' }),
  someMadeWithExtra: plural({
    other: '{made} of {n} payments made, and {extra} paid extra. The last is due in {last}.',
  }),

  // The same chart for a screen reader.
  nothingToShow: 'No payments to show.',
  balanceNever:
    'The balance starts at {amount} and is never repaid at this rate: the line stops before payment {n}.',
  balanceFalls: 'The balance falls from {amount} to nothing with payment {n}, in {when}.',
  todayNoneMade: 'Today no payment is made yet, and {owed} is owed.',
  todayAfter: 'Today, after payment {n}, {owed} is owed.',
  extraPayment: select({
    made: 'An extra payment of {amount} with payment {n}, in {when}.',
    planned: 'A planned extra payment of {amount} with payment {n}, in {when}.',
  }),
} as const

export type LoanCopyMessages = typeof EN
export const LOAN_COPY = /* @__PURE__ */ defineCopy('i18n:loan-copy', EN)
