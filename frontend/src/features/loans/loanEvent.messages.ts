/**
 * What a rate change or an extra payment did to the rest of the loan, for the "i" beside it in Month by
 * month (loanEventCopy.ts). {last} and the like are a day: "15 Mar 2027", or `payment` or `never` for a
 * loan whose dates cannot be read or that never ends.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  payment: 'payment {n}',
  never: 'none: the installment no longer covers the interest',

  // What happened.
  rateOn: 'Rate change on {day}: {before} to {after}',
  rateWith: 'Rate change with payment {n}: {before} to {after}',
  owedThen: 'Owed then: {amount}.',
  extraOn: 'Extra payment of {amount} on {day}',
  extraWith: 'Extra payment of {amount} with payment {n}',
  owed: 'Owed: {before} before, {after} after.',
  dayInterest: plural({
    one: 'Day interest: {interest}, for the {n} day since payment {payment} ({due}) at {rate}, paid with the next installment.',
    other:
      'Day interest: {interest}, for the {n} days since payment {payment} ({due}) at {rate}, paid with the next installment.',
  }),
  /** The same when the extra payment is the last of the loan. */
  dayInterestInIt: plural({
    one: 'Day interest: {interest}, for the {n} day since payment {payment} ({due}) at {rate}, paid with it.',
    other:
      'Day interest: {interest}, for the {n} days since payment {payment} ({due}) at {rate}, paid with it.',
  }),
  noDayInterest: "Paid on payment {n}'s due date, so it owes no day interest.",

  // What the rule did.
  principalStays: 'The principal stays {amount} a month: only the interest changes.',
  workedOutAgain: plural({
    one: 'The installment is worked out again at the new rate for the {n} payment left, so the last payment stays on {last}.',
    other:
      'The installment is worked out again at the new rate for the {n} payments left, so the last payment stays on {last}.',
  }),
  installmentStays:
    'The installment stays {amount}, and the last payment moves to where the balance runs out at it.',
  mayNotRise: plural({
    one: 'The installment may not rise: the shortest term whose installment is no higher than {before} is {n} payment, at {after}.',
    other:
      'The installment may not rise: the shortest term whose installment is no higher than {before} is {n} payments, at {after}.',
  }),
  mayNotRisePrincipal: plural({
    one: 'The installment may not rise: the shortest term whose principal is no higher than {before} is {n} payment, at {after}.',
    other:
      'The installment may not rise: the shortest term whose principal is no higher than {before} is {n} payments, at {after}.',
  }),
  sooner: plural({
    one: 'Finish sooner, as banks do it: the shortest term whose installment is no higher than {before} is {n} payment, at {after}.',
    other:
      'Finish sooner, as banks do it: the shortest term whose installment is no higher than {before} is {n} payments, at {after}.',
  }),
  soonerPrincipal: plural({
    one: 'Finish sooner, as banks do it: the shortest term whose principal is no higher than {before} is {n} payment, at {after}.',
    other:
      'Finish sooner, as banks do it: the shortest term whose principal is no higher than {before} is {n} payments, at {after}.',
  }),
  /** After one of the four above: what a month less would have taken. */
  oneFewer: plural({
    one: '{n} payment would need {amount}, more than before.',
    other: '{n} payments would need {amount}, more than before.',
  }),
  shorten:
    'Finish sooner: the installment stays {amount}, and the loan ends when the balance runs out at it.',
  lower: plural({
    one: 'Pay less each month: the last payment stays on {last}, and the installment is worked out again for the {n} payment left.',
    other:
      'Pay less each month: the last payment stays on {last}, and the installment is worked out again for the {n} payments left.',
  }),
  interestOnlyRate: 'It comes in the interest-only months, so only the interest changes for now.',
  interestOnlyExtra:
    'It comes in the interest-only months: the installments after them are worked out from the lower balance.',
  paidOff: 'It pays off all that was left, so no payments come after it.',

  // The installment and the last payment, before and after.
  amountSame: select({
    installment: 'Installment: {amount}, unchanged.',
    principal: 'Principal each month: {amount}, unchanged.',
  }),
  amountMoved: select({
    installment: 'Installment: {before} before, {after} after.',
    principal: 'Principal each month: {before} before, {after} after.',
  }),
  amountFrom: select({
    installment: 'Installment from then: {amount}.',
    principal: 'Principal each month from then: {amount}.',
  }),
  lastSame: 'Last payment: {last}, unchanged.',
  lastMoved: 'Last payment: {before} before, {after} after.',

  // The interim interest.
  interim: 'Interim interest: {amount}',
  interimDays: plural({
    one: 'For the {n} day from the payout on {from} to {to}, when the first installment period starts.',
    other:
      'For the {n} days from the payout on {from} to {to}, when the first installment period starts.',
  }),
  interimSum: plural({
    other: '{principal} at {rate} a year, for {n} of a 360-day year. Paid once, on {day}.',
  }),
} as const

export type LoanEventMessages = typeof EN
export const LOAN_EVENT = /* @__PURE__ */ defineCopy('i18n:loan-event', EN)
