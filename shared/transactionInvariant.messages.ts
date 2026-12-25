/** What is wrong with a transaction as a whole, in both runtimes (transactionInvariant.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  type: 'Invalid transaction type',
  amount: 'Transaction amount must be a positive number',
  amountLocal: 'Transaction local amount must be a positive number',
  source: 'Source account must be a positive integer',
  destination: 'Destination account must be a positive integer',
  bothSides: 'A transfer must have both source and destination accounts',
  sameSides: 'Transfer source and destination accounts must be different',
} as const;

export type TransactionInvariantMessages = typeof EN;
export const TRANSACTION_WRONG = /* @__PURE__ */ defineCopy('i18n:transaction-wrong', EN);
