/** Getting started's steps: what to do next and why, in the person's own counts and months (orientation.ts). */
import { defineCopy, plural, select } from './i18n/copy.ts';

const EN = {
  // The page a step is done on, as the menu has it.
  page: select({
    import: 'Import',
    bills: 'Bills',
    transactions: 'Transactions',
    budgets: 'Budgets',
    goals: 'Goals',
    loans: 'Loans',
  }),

  importYear: 'Import a year of statements',
  importRest: 'Import the rest of your year',
  // {of} is 12, and {entries} is 3.
  importReason: '{n} of {of} months tracked. A month counts once it holds {entries} entries.',

  // {n} finds of the scan: subscriptions alone, or with a rent among them.
  reviewSubscriptions: plural({
    one: 'Review the subscription we spotted',
    other: 'Review the {n} subscriptions we spotted',
  }),
  reviewRegular: plural({
    one: 'Review the regular payment we spotted',
    other: 'Review the {n} regular payments we spotted',
  }),
  reviewReason: plural({
    one: "It's in your statements but not on Bills yet.",
    other: "They're in your statements but not on Bills yet.",
  }),

  sort: plural({
    one: 'Sort the entry without a category',
    other: 'Sort the {n} entries without a category',
  }),
  // {share} is a percentage: 12%.
  sortReason: "That's {share} of your entries. Budgets and Analytics group spending by category.",

  // {category} and {leftOut} are the names of categories, {month} is September.
  budget: 'Set a budget for {category}',
  budgetReason:
    'You spent more on it in {month} than on any other category with no budget or bill.',
  budgetReasonBut:
    'Not counting {leftOut}, you spent more on it in {month} than on any other category with no budget or bill.',

  heavyMonth: 'See what put {month} in the red',
  heavyMonthReason: '{month} spent more than it earned.',

  // The money a person can reach, in days of what they need every month, or of all they spend.
  cushion: 'Build a one-month cushion',
  cushionNone: select({
    needs: "The money you can reach doesn't cover a day of what you need.",
    spending: "The money you can reach doesn't cover a day of what you spend.",
  }),
  cushionOfNeeds: plural({
    one: 'The money you can reach covers {n} day of what you need.',
    other: 'The money you can reach covers {n} days of what you need.',
  }),
  cushionOfSpending: plural({
    one: 'The money you can reach covers {n} day of what you spend.',
    other: 'The money you can reach covers {n} days of what you spend.',
  }),

  loans: plural({
    one: 'Compare paying your loan off faster',
    other: 'Compare paying your loans off faster',
  }),
  loansReason: plural({
    one: 'You have a loan on file. Loans sets its plan beside a what-if with extra payments.',
    other: 'You have {n} loans on file. Loans sets each plan beside a what-if with extra payments.',
  }),
} as const;

export type OrientationMessages = typeof EN;
export const ORIENTATION = /* @__PURE__ */ defineCopy('i18n:orientation', EN);
