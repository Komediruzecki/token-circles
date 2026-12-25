/**
 * The words of a loan's linked payments: the review of what the bank took (LoanReview.tsx), the sheets
 * of one month, and the toasts of each press.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // What a question's title says it found.
  inOnePart: plural({ one: 'One month in one part', other: '{n} months in one part' }),
  inTwoParts: plural({ one: 'One month in two parts', other: '{n} months in two parts' }),
  inThreeParts: plural({ one: 'One month in three parts', other: '{n} months in three parts' }),
  inParts: plural({ one: 'One month in {parts} parts', other: '{n} months in {parts} parts' }),
  toPayee: plural({ one: 'One payment to {payee}', other: '{n} payments to {payee}' }),
  ofAmount: plural({ one: 'One payment of {amount}', other: '{n} payments of {amount}' }),
  ofAmounts: plural({
    one: 'One payment of {least} to {most}',
    other: '{n} payments of {least} to {most}',
  }),
  fromAccount: plural({ one: 'One payment from {account}', other: '{n} payments from {account}' }),
  fromAnother: plural({
    one: 'One payment from another account',
    other: '{n} payments from another account',
  }),
  asTransfers: plural({
    one: 'One payment kept as a transfer',
    other: '{n} payments kept as transfers',
  }),
  inCategory: plural({ one: 'One payment in {category}', other: '{n} payments in {category}' }),
  inLoansCategory: plural({
    one: "One payment in the loan's category",
    other: "{n} payments in the loan's category",
  }),
  forTwoMonths: 'One payment for two months',
  onAnotherDay: 'Paid on another day',
  onDueDate: 'Paid on the due date',
  late: plural({ one: 'Paid {n} day late', other: 'Paid {n} days late' }),
  early: plural({ one: 'Paid {n} day early', other: 'Paid {n} days early' }),
  noDescription: 'No description',

  // Under it: when, how much, and the plan's amount when it differs.
  facts: '{when} · {amount}',
  factsEachMonth: '{when} · {amount} a month',
  factsWithPlan: '{when} · {amount}, plan {plan}',
  amounts: '{least} to {most}',
  paidAndDue: '{paid}, due {due}',

  // Presses, and how much is left.
  link: plural({ one: 'Link it', other: 'Link {n} payments' }),
  notThisLoan: 'Not this loan',
  notThisLoanBoth: 'Not this loan: both payments',
  notThisLoanAll: plural({ other: 'Not this loan: all {n} payments' }),
  review: plural({ one: 'Review {n} payment', other: 'Review {n} payments' }),
  show: 'Show',
  showMore: plural({ other: 'Show {n} more' }),
  undo: 'Undo',
  takeBack: 'Take back',
  addToPlan: 'Add to the plan',
  anotherWay: 'Paid another way',
  pick: 'Pick a payment',
  linkedOf: plural({ other: '{linked} of {n} linked' }),
  linkedLine: plural({
    one: '{linked} of {n} payment linked',
    other: '{linked} of {n} payments linked',
  }),
  linkedLineLast: plural({
    one: '{linked} of {n} payment linked · last on {day}',
    other: '{linked} of {n} payments linked · last on {day}',
  }),
  matching: plural({
    one: '{n} payment matches the plan',
    other: '{n} payments match the plan',
  }),
  matchingMore: plural({
    one: '{n} more payment matches the plan',
    other: '{n} more payments match the plan',
  }),

  // The review's card, and what is folded under it.
  heading: 'Payments so far',
  notLoaded: "The loan's payments didn't load.",
  paymentsOf: 'The payments of {question}',
  theMatching: plural({
    one: 'The {n} payment matches the plan',
    other: 'The {n} payments match the plan',
  }),
  theMatchingMore: plural({
    one: 'The {n} more payment matches the plan',
    other: 'The {n} more payments match the plan',
  }),
  payments: plural({ one: '{n} payment', other: '{n} payments' }),
  months: plural({ one: '{n} month', other: '{n} months' }),
  noneFound: 'No payment found',
  beforeFirst: '{month}, before your first transaction',
  beforeFirstMonths: '{from} to {to}, before your first transaction',
  linkedHeading: 'Linked',
  runOf: '{what}, {day}',
  runAnotherWay: '{when}, paid another way',
  runLinked: 'Linked {day}',

  // What a press did.
  linked: plural({ one: 'Linked {n} payment.', other: 'Linked {n} payments.' }),
  unlinked: plural({ one: 'Unlinked it.', other: 'Unlinked {n} payments.' }),
  linkedAgain: plural({ one: '{n} payment linked again.', other: '{n} payments linked again.' }),
  tookBack: plural({ one: 'Took back {n} payment.', other: 'Took back {n} payments.' }),
  linkedTo: 'Linked to {month}.',
  leftOut: plural({
    one: 'Left out: not this loan.',
    other: 'Left out {n} payments: not this loan.',
  }),
  backInReview: plural({ one: 'Back in the review.', other: '{n} back in the review.' }),
  monthAnotherWay: '{month} paid another way.',
  monthsAnotherWay: plural({ other: '{n} months paid another way.' }),
  takenBack: 'Taken back.',
  monthsTakenBack: '{when} taken back.',
  roleTakenBack: select({
    installment: 'Installment taken back.',
    extra: 'Extra payment taken back.',
    fee: 'Fee taken back.',
    interim: 'Interim interest taken back.',
    insurance: 'Insurance taken back.',
    payout: 'Money paid out taken back.',
  }),
  undone: 'Undone.',
  notUndone: "Couldn't undo that. Try again.",
  notLinked: "Couldn't link the payment. Try again.",
  notLinkedMany: "Couldn't link the payments. Try again.",
  notLeftOut: "Couldn't leave them out. Try again.",
  notMarked: "Couldn't mark it as paid another way. Try again.",
  notTakenBack: "Couldn't take it back. Try again.",
  notTakenBackMany: "Couldn't take them back. Try again.",

  // Pick a payment for one month.
  closePick: 'Close Pick a payment',
  readingNear: 'Reading the payments near {day}…',
  nearNotLoaded: "The payments near {day} didn't load.",
  noneBetween: 'No payment between {from} and {to}.',

  // The payment a Paid cell opens.
  interimOn: 'Interim interest, {day}',
  closePayment: 'Close the payment',
  paid: 'Paid',
  otherWay: 'Another way',
  amount: 'Amount',
  text: 'Text',
  account: 'Account',
  onBill: "On the loan's bill",
  openTransaction: 'Open transaction',
} as const

export type LoanReviewMessages = typeof EN
export const LOAN_REVIEW = /* @__PURE__ */ defineCopy('i18n:loan-review', EN)
