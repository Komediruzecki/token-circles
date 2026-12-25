/**
 * Why a category is refused, in both runtimes (categorySchema.ts): a form shows it under the field, a
 * summary joins several.
 */
import { defineCopy } from './i18n/copy';

const EN = {
  name: 'Give the category a name.',
  // CATEGORY_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  type: 'Choose Expense or Income.',
  color: "That color can't be used. Pick another one.",
  icon: 'Type an icon name, like utensils, or leave it blank.',
  parent: 'Choose a parent category from the list, or leave it empty.',
  taxDeductible: 'Set tax deductible to true or false.',
  excludeFromTotals: 'Set exclude from totals to true or false.',
  holdsLoans: 'Set holds loans to true or false.',
  holdsLoansExclude: 'A loan category must stay excluded from totals and charts.',
  holdsLoansType: 'Only an expense or income category can hold loans.',
  kind: 'Choose a kind from the list, or leave it empty.',
  essential: 'Set needed every month to true or false, or leave it empty for the kind to decide.',
  kindOnExpense: 'Only an expense category takes a kind.',
  essentialOnExpense: 'Only an expense category can be needed every month.',
  taken: 'You already have a category called "{name}". Choose another name.',
} as const;

export type CategorySchemaMessages = typeof EN;
export const CATEGORY_MESSAGES = /* @__PURE__ */ defineCopy('i18n:category-schema', EN);
