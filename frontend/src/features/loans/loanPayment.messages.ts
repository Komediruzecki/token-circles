/**
 * The words a loan payment is told in: on the Loans page, in "Which loan does it pay?" and in the Add
 * loan form it opens. An amount has no currency sign ("640.00"), as the bank's statement line reads.
 */
import { defineCopy, ordinal, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  action: 'This is a loan payment',
  whichLoan: 'Which loan does it pay?',
  addNew: 'Add a new loan',
  whatWasIt: 'What was it?',
  anotherLoan: 'Another loan',
  notSeenYet: 'Not seen yet',
  badge: 'Loan',
  // The row of an entry's sheet that names the loan it pays.
  ofCharge: 'Loan',
  heading: 'Loan payments',
  notBound: "Couldn't link the payment to the loan. Try again.",
  loansFailed: "Your loans didn't load. Try again.",

  /** What a linked payment is called: in Linked, in a question, among the answers to one. */
  role: select({
    installment: 'Installment',
    extra: 'Extra payment',
    fee: 'Fee',
    interim: 'Interim interest',
    insurance: 'Insurance',
    payout: 'Money paid out',
  }),
  paymentFor: 'Payment for {month}',
  due: 'Due {day}',
  paidOn: 'Paid {day}',
  paidAnotherWay: 'Paid another way',
  paidThisMonth: 'Paid this month · {day}',

  bankTakes: 'Your bank takes {amount} a month.',
  payment: '{amount} on {day}',
  scheduleExpects: 'This schedule expects {amount}. Check the rate or the balance.',
  bankDay: ordinal({
    one: 'Your bank takes it on the {n}st.',
    two: 'Your bank takes it on the {n}nd.',
    few: 'Your bank takes it on the {n}rd.',
    other: 'Your bank takes it on the {n}th.',
  }),
  scheduleDay: ordinal({
    one: 'The schedule says the {n}st.',
    two: 'The schedule says the {n}nd.',
    few: 'The schedule says the {n}rd.',
    other: 'The schedule says the {n}th.',
  }),
  useDay: ordinal({
    one: 'Use the {n}st',
    two: 'Use the {n}nd',
    few: 'Use the {n}rd',
    other: 'Use the {n}th',
  }),
  paymentsSeen: plural({
    one: '{n} payment seen · last on {day}',
    other: '{n} payments seen · last on {day}',
  }),

  // What a binding did.
  hasItAlready: '"{loan}" has this payment already.',
  linkedFor: 'Linked to "{loan}" for {month}.',
  linkedAs: select({
    extra: 'Linked to "{loan}" as an extra payment.',
    fee: 'Linked to "{loan}" as a fee.',
    interim: 'Linked to "{loan}" as interim interest.',
    insurance: 'Linked to "{loan}" as insurance.',
    payout: 'Linked to "{loan}" as money paid out.',
  }),
  linkedShown: 'Linked to "{loan}". Its payments show on the Loans page.',
  linked: plural({
    one: 'Linked {n} payment to "{loan}".',
    other: 'Linked {n} payments to "{loan}".',
  }),
  noneLinked: 'Nothing new was linked to "{loan}".',
  taken: plural({
    one: '{n} is on another bill or loan already.',
    other: '{n} are on another bill or loan already.',
  }),
  unclear: plural({
    one: "{n} wasn't linked: open it to say what it was.",
    other: "{n} weren't linked: open each one to say what it was.",
  }),
  leftOut: plural({
    one: "{n} wasn't linked: it's on another bill, or its date is paid already.",
    other: "{n} weren't linked: they're on another bill, or their dates are paid already.",
  }),
  early: plural({
    one: "{n} pays the next period's bill: link it once that period starts.",
    other: "{n} pay a later period's bill: link them once that period starts.",
  }),
  toCheck: plural({ other: 'Bills asks about {n} under Payments to check.' }),

  // Why a binding stopped.
  billsIncomplete: "Your bills didn't load in full. Try again.",
  onManyBills: plural({
    other:
      'These payments are on {n} bills: {bills}. Pick the payments of one of them and try again.',
  }),
  onOtherLoan:
    'These payments pay the bill for "{loan}". Pick that loan, or open the bill and choose Not a loan payment first.',
  onOtherLoansHistory: 'It\'s linked to "{loan}" already. Take it back there first.',

  // The dialog, and what a press in it says.
  loading: 'Loading your loans.',
  linking: 'Linking…',
  addedNotLinked: 'Added "{loan}". {why}',
  notLinkedToNew: "Couldn't link the payment to it. Try again.",

  // The loan page's section about the payment.
  panel: 'The payment your bank takes',
  dayMoved: ordinal({
    one: "The schedule's payments are on the {n}st now.",
    two: "The schedule's payments are on the {n}nd now.",
    few: "The schedule's payments are on the {n}rd now.",
    other: "The schedule's payments are on the {n}th now.",
  }),
  dayNotMoved: "Couldn't move the payment day. Try again.",

  // The bill of a loan.
  billBadge: 'A loan payment',
  notALoanPayment: 'Not a loan payment',
  notUnbound: "Couldn't take the bill off its loan. Try again.",
  unbound: "It's a plain bill again. Its payments stay on it.",
  hasBill: 'Linked to {bill} already',
} as const

export type LoanPaymentMessages = typeof EN
export const LOAN_PAYMENT = /* @__PURE__ */ defineCopy('i18n:loan-payment', EN)
