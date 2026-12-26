/**
 * What a bill asks about its payment, and the answers: a payment that hasn't shown up
 * (MissedPayment.tsx, whose question is in shared/billMissed.messages.ts), a charge that almost fits
 * (PaymentsToCheck.tsx), and payee words that find nothing (PayeeWordsOff.tsx).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // A payment that hasn't shown up.
  link: 'Link a transaction',
  outside: 'Paid outside the app',
  standingOrder: 'Set up a standing order',
  stopTracking: 'Stop tracking',
  stopped: `Stopped tracking "{bill}". It's under Paused in Bills.`,
  notStopped: "Couldn't stop tracking it. Try again.",
  stillPaying: 'Still paying',
  stays: 'Got it. "{bill}" stays on your list.',

  // Payments to check.
  toCheck: 'Payments to check',
  noDescription: 'No description',
  bankPaid: 'No import covers {day} yet. Did your bank pay {bill}?',
  earlierDates: plural({
    one: '{n} earlier date has no import or payment either.',
    other: '{n} earlier dates have no import or payment either.',
  }),
  addPayment: 'Add payment',
  notPaid: 'Not paid',
  notAdded: "Couldn't add the payment. Try again.",
  otherAmount: 'Is this your {bill} payment? {amount} instead of {expected}.',
  otherAccount: "Is this your {bill} payment? It's on another account.",
  otherBill: 'Is this your {bill} payment? It fits another bill too.',
  markPaid: 'Mark paid',
  notThisOne: 'Not this one',
  // The bank's charge for a date that has a payment already.
  replacesAmount:
    "Your bank's charge for {bill} is {amount}, not {expected}. Replace the payment the app recorded?",
  replaces: "Your bank's charge for {bill} is here. Replace the payment the app recorded?",
  replace: 'Replace',
  replacesMine:
    "Your bank's charge for {bill} is here. Remove the payment you marked by hand on {day}?",
  removeMine: 'Remove mine',
  keepBoth: 'Keep both',
  notSaved: "Couldn't save that. Try again.",

  // Payee words that find nothing.
  wordsOff: `"{words}" is on entries that aren't this bill's, so it finds no charges`,
  forget: 'Forget payee',
  forgetting: 'Forgetting...',
  notForgotten: "Couldn't forget the payee. Try again.",
} as const

export type BillQuestionsMessages = typeof EN
export const BILL_ASKS = /* @__PURE__ */ defineCopy('i18n:billQuestions', EN)
