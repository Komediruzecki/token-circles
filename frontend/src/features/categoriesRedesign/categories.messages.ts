/** The Categories page (CategoriesRedesign.tsx). Its form and its Remembered tab have files of their own. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // The two halves of the page, and their group's name for a screen reader.
  show: 'Show',
  view: select({ categories: 'Categories', remembered: 'Remembered' }),
  // A tablist's name, and its tabs. Each has its count behind it: "Expenses (4)".
  tabs: 'Category type',
  tab: select({ expense: 'Expenses', income: 'Income', all: 'All' }),
  search: 'Search categories',
  searchHint: 'Search categories...',
  clearField: 'Clear category search',
  add: 'Add category',

  loading: 'Loading categories...',
  notLoaded: "Couldn't load your categories. Try again.",
  retry: 'Retry',
  none: 'No categories yet',
  noneHelp: 'Create your first category to organize your transactions and monthly budgets.',
  // {name} is the category's.
  deleted: 'Deleted "{name}".',
  gone: 'That category was already deleted.',
  notDeleted: "Couldn't delete the category. Try again.",

  // The figures on top.
  summary: 'Categories overview',
  expense: 'Expense',
  withLimits: plural({ one: '{n} with monthly limits', other: '{n} with monthly limits' }),
  income: 'Income',
  sources: 'Active sources',
  excluded: 'Excluded',
  excludedHelp: 'Reimbursable or neutral',

  heading: select({
    expense: 'Expense categories',
    income: 'Income categories',
    all: 'All categories',
  }),
  // {words} is what was typed in the search.
  noMatch: 'No categories match "{words}".',
  noneHere: select({
    expense: 'No expense categories yet.',
    income: 'No income categories yet.',
  }),
  showAll: 'Show all categories',
  clearSearch: 'Clear search',

  // A category's row. What it is stored as, which the search finds it by too.
  type: select({
    expense: 'Expense',
    income: 'Income',
    transfer: 'Transfer',
    account: 'Account',
  }),
  // One without a type.
  noType: 'Category',
  // {kind} is what it holds: "Housing".
  essential: '{kind} · Essential',
  spent: '{amount} spent',
  loans: 'Loans',
  notInTotals: 'Excluded from totals',
  setBudget: 'Set budget',
  setBudgetFor: 'Set budget for {name}',
  aMonth: '{amount}/mo',
  openBudget: 'Open {name} budget ({amount} per month)',
  edit: 'Edit {name}',
} as const

export type CategoriesMessages = typeof EN
export const CATEGORIES = /* @__PURE__ */ defineCopy('i18n:categories', EN)
