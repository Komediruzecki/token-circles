/**
 * Why forgiving the rest of a loan is refused, and an edit to the row it left, in both runtimes
 * (peopleForgive.ts). The day has the words of any transaction's (transactionSchema.messages.ts).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  currency: 'Choose the currency to forgive.',
  // {currency} is a code, EUR.
  nothingOwed: 'Nothing is owed to you in {currency}.',
  category: 'Pick a spending category, not a loan category.',
  // An edit that would turn a forgive row back into a loan row, or into money in.
  rowForgives: 'This row forgives a loan. Delete it to open the loan again.',
  // An edit that would put a forgive row on an account, which would spend the money twice.
  rowOffAccounts: 'A forgive row stays off your accounts: the money left one when you lent it.',
} as const;

export type PeopleForgiveMessages = typeof EN;
export const FORGIVE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:people-forgive', EN);
