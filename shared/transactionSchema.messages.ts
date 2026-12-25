/**
 * Why a transaction is refused, in both runtimes (transactionSchema.ts): a form shows it under the field,
 * a summary joins several. What it says of a person or a loan row is in peopleLedger.messages.ts.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  type: 'Choose Expense, Income or Transfer.',
  amount: 'Enter the amount.',
  amountNumber: 'Enter the amount as a number, like 12.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountCents: 'Use at most two decimal places, like 12.50.',
  amountMax: 'Enter an amount below one trillion.',
  amountLocal: 'Enter the local amount as a number more than zero, or leave it blank.',
  exchangeRate: 'Enter the exchange rate as a number more than zero, or leave it blank.',
  date: 'Enter a real date, written like 2026-03-31.',
  currency: 'Choose a currency from the list.',
  category: 'Choose a category from the list, or leave it uncategorized.',
  account: 'Choose one of your accounts from the list.',
  transferFrom: 'Choose the account the money comes from.',
  transferTo: 'Choose the account the money goes to.',
  transferSame: 'Choose a different account from the one the money comes from.',
  description: 'Write the description as text.',
  beneficiary: 'Write the beneficiary as text.',
  payor: 'Write the payor as text.',
  notes: 'Write the notes as text.',
  meansOfPayment: 'Write the means of payment as text.',
  reconciled: 'Set reconciled to true or false.',
} as const;

export type TransactionSchemaMessages = typeof EN;
export const TRANSACTION_MESSAGES = /* @__PURE__ */ defineCopy('i18n:transaction-schema', EN);
