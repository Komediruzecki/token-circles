/**
 * What both runtimes answer Mark paid with, its undo, and a charge that is linked to a bill
 * (billPayments.ts), where they refuse one.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  alreadyPaid: 'Bill already paid for current period',
  badChoice: 'Choose how the bill was paid: a charge, outside the app, or a new expense.',
  chargeMissing: "That charge isn't in this bill's profile.",
  chargeNotExpense: 'Only an expense can pay a bill.',
  chargeTaken: 'That charge already pays a bill.',
  chargeTakenByLoan: 'That charge is already linked to a loan.',
  chargeTooFar: 'That charge is too far from the date the bill is due.',
  chargeTooEarly: "That charge pays the next period's bill. Link it once that period starts.",
  noPaymentToUndo: 'This bill has no payment to undo.',
  paymentAlreadyUndone: 'That payment was already undone.',
  expenseChanged: "This bill's payment was changed on another device. Reload and try again.",
  badOccurrence: "That isn't a date this bill was due on.",
} as const;

export type BillPaymentMessages = typeof EN;
export const BILL_PAYMENT_MESSAGES = /* @__PURE__ */ defineCopy('i18n:bill-payments', EN);
