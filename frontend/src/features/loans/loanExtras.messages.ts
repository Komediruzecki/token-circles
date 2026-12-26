/** The Extra payments tab: LoanExtras.tsx, its form (extraPaymentForm.ts) and the loan's rate periods. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Extra payments',
  about: 'What a saved extra payment does',
  finishSooner:
    'A saved extra payment finishes the loan sooner: the installment stays the same and the last payment comes earlier. Compare shows what paying less each month would do instead.',
  finishSoonerBank:
    'A saved extra payment finishes the loan sooner, as banks do it: the loan takes the shortest term whose installment is no higher than before, so the installment drops a little too. Paid on a day of its own, it owes interest for the days since the payment before. Compare shows what paying less each month would do instead.',
  none: 'No extra payments saved on this loan.',
  someoneElses:
    'This loan belongs to {name}. Switch to {name} to add, change or remove extra payments.',

  // When one is paid.
  withPayment: 'Payment {n}',
  withPaymentOn: 'Payment {n}, {day}',
  paidAfter: 'Paid {day}, after payment {n}',

  // The form (ExtraPaymentDialog.tsx).
  paidOn: 'Paid on',
  /** Asked for a payment by its number, on a loan without dates. */
  when: 'When',
  amount: 'Amount',
  note: 'Note',
  dayMissing: 'Choose the day it is paid.',
  /** Under the day, on a loan where only the payment counts. */
  goesWith: 'Goes with payment {n}, due {day}.',
  /** On a loan that follows its bank: behind the "i", under a day after a due date, under a due date. */
  dayWanted: 'The day the bank booked it.',
  dayInterest: plural({
    one: 'After payment {payment} ({due}): {n} day of interest on it goes with the next installment.',
    other:
      'After payment {payment} ({due}): {n} days of interest on it go with the next installment.',
  }),
  noDayInterest: "Payment {n}'s due date: no day interest.",
  /** The button, and the title of its dialog. */
  add: 'Add extra payment',
  edit: 'Edit extra payment',
  addedOn: 'Added {amount} paid on {day} to "{loan}".',
  addedWith: 'Added {amount} with payment {n} to "{loan}".',
  changedOn: 'Saved your changes to the extra payment paid on {day}.',
  changedWith: 'Saved your changes to the extra payment with payment {n}.',
  notAdded: "Couldn't save the extra payment. Try again.",
  notChanged: "Couldn't update the extra payment. Try again.",

  // On a saved one.
  change: 'Change',
  changeOne: 'Change the extra payment with payment {n}',
  remove: 'Remove',
  removePaidOn: 'Remove the extra payment paid on {day}',
  removeWith: 'Remove the extra payment with payment {n}',
  removePaidOnAsk: 'Remove the extra payment of {amount} paid on {day}?',
  removeWithAsk: 'Remove the extra payment of {amount} with payment {n}?',
  removed: 'Extra payment removed',
  alreadyRemoved: 'That extra payment was already removed.',
  notRemoved: "Couldn't remove the extra payment. Try again.",

  // The rate periods.
  rates: 'Rates',
  ratesAbout: 'How rate periods are charged',
  ratesInfo:
    "A rate period charges its own rate for the payments it covers, and the installment is worked out again from there. The loan's own rate is charged on every other payment.",
  ownRate: "The loan's own rate",
  now: 'Now',
  span: 'Payments {from} to {to}',
  spanSince: 'Payments {from} to {to}, interest from {day}',
  spanOn: 'From payment {from}',
  spanOnSince: 'From payment {from}, interest from {day}',
  editRates: 'Edit rates',
} as const

export type LoanExtrasMessages = typeof EN
export const LOAN_EXTRAS = /* @__PURE__ */ defineCopy('i18n:loan-extras', EN)
