/** Why the choices of an import are refused, in both runtimes (importChoices.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  mapping: 'Send the columns as an object of fields and header names, like {"date": "Date"}.',
  category_types:
    'Send the Category types as an object of names and types, like {"Groceries": "expense"}.',
  picked_types: 'Send the names picked by hand as a list, like ["Savings"].',
  account_types:
    'Send the account types as an object of names and types, like {"Savings": "savings"}.',
  account_balances:
    'Send the starting balances as an object of names and amounts, like {"Savings": "250.00"}.',
  account_balance_dates:
    'Send the starting dates as an object of names and dates, like {"Savings": "2026-01-31"}.',
  start_date: 'Enter the tracking start date written like 2026-01-31, or leave it blank.',
  handling: 'Send the handling as an object, like {"mirroredMoves": "keep-both"}.',
  tooMany: 'Keep it to 1000 names or fewer.',
  check_reason: 'Send the check reason as null, which clears it, or leave it out.',
} as const;

export type ImportChoicesMessages = typeof EN;
export const IMPORT_CHOICES_MESSAGES = /* @__PURE__ */ defineCopy('i18n:import-choices', EN);
