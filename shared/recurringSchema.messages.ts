/**
 * Why a recurring rule is refused, in both runtimes (recurringSchema.ts): a form shows it under the field,
 * a summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  description: 'Describe the payment, like Rent or Salary.',
  amount: 'Enter the amount.',
  amountNumber: 'Enter the amount as a number, like 12.50.',
  amountPositive: 'Enter an amount more than zero.',
  amountCents: 'Use at most two decimal places, like 12.50.',
  amountMax: 'Enter an amount below one trillion.',
  type: 'Choose Expense, Income or Transfer.',
  frequency: 'Choose Daily, Weekly, Monthly or Yearly.',
  dayOfMonth: 'Enter a day of the month from 1 to 31, or leave it blank.',
  nextDate: 'Choose the date it is next due.',
  nextDateReal: 'Enter a real date, written like 2026-03-31.',
  category: 'Choose a category from the list, or leave it blank.',
  account: 'Choose one of your accounts from the list, or leave it blank.',
  transferAccount: 'Choose one of your accounts from the list.',
  transferFrom: 'Choose the account the money comes from.',
  transferTo: 'Choose the account the money goes to.',
  transferSame: 'Choose a different account from the one the money comes from.',
  notes: 'Write the notes as text.',
  active: 'Set the rule to active or paused.',
  notFound: 'Recurring transaction not found',
  populated: 'This period is already in your transactions.',
  unreadableNextDate: "This rule's next date can't be read. Edit the rule and set its date again.",
} as const;

export type RecurringSchemaMessages = typeof EN;
export const RECURRING_MESSAGES = /* @__PURE__ */ defineCopy('i18n:recurring-schema', EN);
