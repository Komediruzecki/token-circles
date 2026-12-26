/**
 * Search, which every page's header opens: the field, where it looks, the rows and what a row says
 * (SearchPanel.tsx). An amount or a date comes written.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  field: 'Search dashboard records',
  hint: 'Search categories, entries, bills, loans, accounts...',
  clear: 'Clear search',

  scopes: 'Search scope',
  scope: select({
    all: 'All',
    categories: 'Categories',
    transactions: 'Transactions',
    bills: 'Bills',
    loans: 'Loans',
    accounts: 'Accounts',
    goals: 'Goals',
    badges: 'Badges',
  }),
  totalsOnly:
    'Household totals-only mode is active. Individual transactions, bills, loans, and accounts are hidden; pages and badges remain searchable.',

  // Before anything is typed.
  recent: 'Recent searches',
  jump: 'Quick jump',
  subscriptions: 'Subscriptions',

  loading: 'Loading records...',
  someNotLoaded: "Some of your records didn't load.",
  noMatch: 'No matches for "{typed}".',
  noMatchThen: 'Try another keyword, switch scope to All, or search the full ledger.',
  nothingHere: 'No items in this section yet.',
  nothingHereThen: 'Switch scope to All or type a keyword to search across your workspace.',
  searchTransactions: 'Search all transactions',

  results: 'Search results',
  count: plural({ one: '{n} result', other: '{n} results' }),
  openBudgets: 'Open Budgets',
  allBadges: 'See all badges',
  openSubscriptions: 'Open Subscriptions',
  openLoans: 'Open Loans',
  openAccounts: 'Open Accounts',
  openGoals: 'Open Goals',
  openTransactions: 'Open in Transactions',

  /** What a row is, in front of what it says of itself. */
  group: select({
    transactions: 'Transactions',
    bills: 'Bills & subscriptions',
    loans: 'Loans',
    accounts: 'Accounts',
    goals: 'Goals',
    badges: 'Badges',
    pages: 'Pages & views',
  }),

  // A category.
  income: 'Income category',
  incomeWith: 'Income · {amount}',
  excluded: 'Excluded from totals',
  used: '{spent} / {limit} · {percent} used',
  noLimit: '{spent} spent · No limit',
  setBudget: 'Set budget',
  entries: 'Entries',

  // An entry, a bill, a loan, an account, a goal and a badge.
  transaction: 'Transaction',
  bill: '{often} · Bill',
  subscription: '{often} · Subscription',
  recurringIn: '{often} · {category}',
  loan: 'Loan',
  loanAt: 'Loan at {rate}',
  account: select({
    giro: 'Giro account',
    savings: 'Savings account',
    ib: 'Investment account',
    cash: 'Cash account',
    credit: 'Credit account',
    property: 'Property account',
    other: 'Other account',
  }),
  goal: 'Savings goal',
  goalSaved: '{percent} of {target}',
  goalSavedNote: '{percent} of {target} · {note}',
  badgeEarned: 'Earned {date} · {rule}',

  // Dashboard's views, and the pages, which have their names from the menu (core/pages.messages.ts).
  view: select({
    spending: 'Spending overview',
    subscriptions: 'Subscriptions tracker',
    wealth: 'Wealth & net worth',
    progress: 'Progress & badges',
  }),
  viewAbout: select({
    spending: 'Dashboard focus · Budget orbit and pace',
    subscriptions: 'Dashboard focus · Next 30 days and recurring bills',
    wealth: 'Dashboard focus · Accounts, savings rate, holdings',
    progress: 'Dashboard focus · Seven circles, streak, badges',
  }),
  pageAbout: select({
    transactions: 'Page · Filter, edit, and reconcile entries',
    budgets: 'Page · Monthly limits and rollover',
    bills: 'Page · Scheduled bills and subscriptions',
    loans: 'Page · Mortgages, balances, payoff schedule',
    accounts: 'Page · Checking, savings, investment accounts',
    goals: 'Page · Targets and contribution progress',
    analytics: 'Page · Trends, cash flow, and category charts',
    retirement: 'Page · Long-term net worth projection',
    portfolio: 'Page · Holdings and market value',
    import: 'Page · Bank statements and CSV upload',
    transferReviews: 'Page · Review duplicate transfers, top-ups, and waiting rows',
    people: 'Page · Money lent, borrowed, and repaid per person',
    settings: 'Page · Currency, themes, profiles, backups',
  }),

  /**
   * What finds a row beside its own words. Nobody reads these: they are what a person may type, so a
   * translation has what is typed in its language.
   */
  finds: select({
    category: 'category budget limit',
    excludedCategory: 'expense category',
    incomeCategory: 'income category',
    bill: 'bill recurring',
    subscription: 'subscription recurring',
    recurring: 'recurring subscription',
    loan: 'loan debt mortgage',
    account: 'balance',
    goal: 'savings goal target',
    badge: 'badge',
    earnedBadge: 'badge earned',
  }),
  findsView: select({
    spending: 'spending budget orbit pace dashboard',
    subscriptions: 'subscriptions bills recurring schedule dashboard',
    wealth: 'wealth net worth accounts portfolio holdings savings',
    progress: 'progress badges streak circles milestones',
  }),
  findsPage: select({
    transactions: 'transactions entries expenses income ledger',
    budgets: 'budgets limits allocations monthly',
    bills: 'bills subscriptions due calendar',
    loans: 'loans mortgage debt interest payoff',
    accounts: 'accounts banks balances checking savings',
    goals: 'goals emergency fund targets savings',
    analytics: 'analytics charts trends reports sankey',
    retirement: 'retirement fire projection calculator',
    portfolio: 'portfolio stocks etf holdings investments',
    import: 'import csv bank statement upload',
    transferReviews: 'transfers check review pairs duplicate card wallet unlink waiting',
    people: 'who owes whom people lent borrowed repaid loans',
    settings: 'settings preferences theme currency profile export',
  }),
} as const

export type SearchMessages = typeof EN
export const SEARCH = /* @__PURE__ */ defineCopy('i18n:search', EN)
