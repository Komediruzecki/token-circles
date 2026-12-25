/**
 * Why a bill is refused, in both runtimes (billSchema.ts): a form shows it under the field, a summary
 * joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the bill a name.',
  // BILL_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  amount: 'Enter the amount.',
  amountNumber: 'Enter the amount as a number, like 12.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountCents: 'Use at most two decimal places, like 12.50.',
  amountMax: 'Enter an amount below one trillion.',
  dueDate: 'Choose the date it is due.',
  dueDateReal: 'Enter a real date, written like 2026-03-31.',
  frequency: 'Choose Monthly, Weekly, Biweekly or Yearly.',
  dayOfMonth: 'Enter a day of the month from 1 to 31, or leave it blank.',
  category: 'Choose a category from the list, or leave it blank.',
  account: 'Choose one of your accounts from the list, or leave it blank.',
  type: 'Choose Regular Bill or Subscription.',
  autopay: 'Turn autopay on or off.',
  active: 'Set the bill to active or paused.',
  notes: 'Write the notes as text.',
  payeePattern: 'Write the payee as text, like the name on your bank statement.',
  // PAYEE_PATTERN_MAX.
  payeePatternLength: 'Keep the payee to 60 characters or fewer.',
  rangeMin: 'Enter the lowest amount as a number, like 40.00.',
  rangeMax: 'Enter the highest amount as a number, like 60.00.',
  rangeBoth: 'Enter both the lowest and the highest amount, or neither.',
  rangeOrder: 'Make the highest amount at least the lowest.',
  loan: 'Choose one of your loans from the list, or leave it blank.',
  loanTaken: 'That loan has its payment bill already. Link the charges to that bill instead.',
} as const;

export type BillSchemaMessages = typeof EN;
export const BILL_MESSAGES = /* @__PURE__ */ defineCopy('i18n:bill-schema', EN);
