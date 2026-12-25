/**
 * Why a budget, a month of one or its rollover is refused, in both runtimes (budgetSchema.ts): a form shows
 * it under the field, a summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  category: 'Choose the category this budget is for.',
  amount: 'Enter the budget amount.',
  amountNumber: 'Enter the amount as a number, like 250.00.',
  amountNegative: 'Enter an amount of zero or more.',
  amountCents: 'Use at most two decimal places, like 250.50.',
  amountMax: 'Enter an amount below one trillion.',
  period: 'Choose Monthly, Weekly or Yearly.',
  startDate: 'Enter a real date, written like 2026-03-01.',
  endDate: 'Enter an end date on or after the start date, or leave it blank.',
  rollover: 'Turn rollover on or off.',
  rolloverAmount: 'Enter the rollover amount as a number, like 25.00.',
  rolloverUsed: 'Enter the rollover used as a number of zero or more, like 25.00.',
  rolloverNothing: 'Turn rollover on or off, or give its amount.',
  month: 'Choose a month, written like 2026-03.',
} as const;

export type BudgetSchemaMessages = typeof EN;
export const BUDGET_MESSAGES = /* @__PURE__ */ defineCopy('i18n:budget-schema', EN);
