/**
 * What a change to entries, tags, categories or budgets is refused with, or answers when there was nothing
 * to do, in both runtimes. What a form's own value is refused with stands beside its check
 * (transactionSchema.messages.ts and the like).
 */
import { defineCopy } from './i18n/copy';

const EN = {
  // Several transactions at once.
  loansOnly: 'Only money out (expense) and money in (income) transactions can be marked as loans.',
  noneMatch: 'No matching transactions found',
  tooMany: 'Cannot update more than 1000 transactions at once',
  categoryElsewhere: 'Category does not belong to this profile',
  twoAccounts: 'Bulk conversion to transfer requires choosing two accounts',
  oneHalf:
    'This transaction is one half of a transfer between two profiles. Reverse the transfer under Who owes whom in Settings, Household, which removes both halves together.',
  changedElsewhere: 'This transaction was changed on another device. Reload and try again.',
  ownerDeletes: 'Only the profile owner can delete all transactions in this profile',

  // Tags and categories.
  tagTooMany: 'Cannot tag more than 1000 transactions at once',
  noRules: 'This tag has no rules to apply',
  ownerResetsCategories: 'Only the profile owner can reset the categories in this profile',

  // Budgets, from the month before or from what was spent.
  noBudgetsBefore: 'No budgets found for previous month',
  noExpensesBefore: 'No expenses found for previous month',
  nothingToFill: 'No expenses to backfill',
  noExpenses: 'No expenses in the selected range',

  // The retirement calculator.
  retirementAge: 'Retirement age must be greater than current age',

  // An amount in another currency than the accounts are kept in: {currency} is its code.
  accountsUse:
    'Account balances use {currency}. Change the base currency in Settings before adding financial data.',

  // The rates a currency is converted at. {currency} is its code.
  rates: 'Failed to fetch exchange rates',
  rate: 'Failed to fetch exchange rate',
  noRate: 'Rate not found for {currency}',
} as const;

export type EntryAnswersMessages = typeof EN;
export const ENTRY_ANSWERS = /* @__PURE__ */ defineCopy('i18n:entry-answers', EN);
