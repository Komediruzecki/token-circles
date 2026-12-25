/**
 * Why an account is refused, in both runtimes (accountSchema.ts): a form shows it under the field, a
 * summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the account a name.',
  // ACCOUNT_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  type: 'Choose Giro, Savings, Investment, Cash, Credit card or Property.',
  balance: 'Enter the balance as a number, like 1250.50.',
  startingBalance: 'Enter the starting balance as a number, like 1250.50.',
  startingDate: 'Enter a real date, written like 2026-03-31, or leave it blank.',
  currency: 'Use a three-letter currency code, like EUR.',
  bankName: 'Write the bank name as text.',
  notes: 'Write the notes as text.',
  creditLimit: 'Enter the limit as an amount of 0 or more, like 2000, or leave it blank.',
  creditRate: 'Enter the rate as a percentage from 0 to 100, like 15.9, or leave it blank.',
  creditLimitType: 'Only a credit card or a Giro account has a limit.',
  creditRateType: 'Only a credit card or a Giro account has an interest rate.',
  inNetWorth: 'Say yes or no to counting it in net worth.',
  // A property without its worth, or with one that is not a number (migration 0075).
  worth: "Enter what it's worth, like 230000.",
  // The 409 for deleting an account that rows still use, in both runtimes.
  inUse: 'This account has transactions. Move them to another account or delete them first.',
  // An import's refusal of an account to create whose type the app does not have.
  imported:
    '"{name}" has an account type the app does not have. Choose Giro, Savings, Investment, Cash, Credit card or Property.',
} as const;

export type AccountSchemaMessages = typeof EN;
export const ACCOUNT_MESSAGES = /* @__PURE__ */ defineCopy('i18n:account-schema', EN);
