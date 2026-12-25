/**
 * Your next step (nextStep.ts): what to do now, why, and what comes after it, in the person's own
 * figures. A step has two names: its title, and how the line after another step lists it (`…Then`),
 * where it stands inside a sentence.
 *
 * An amount goes in written, "€1,000", and so does a share, "12%".
 */
import { defineCopy, plural, select } from '../i18n/copy';

const EN = {
  // The step's button, with the page as the menu has it.
  open: 'Open {page}',
  page: select({
    accounts: 'Accounts',
    budgets: 'Budgets',
    goals: 'Goals',
    import: 'Import',
    loans: 'Loans',
    retirement: 'Retirement',
    transactions: 'Transactions',
  }),
  reload: 'Reload',
  // {after} is the text below, in bold on Dashboard, and {steps} one or two of the names in it.
  then: '{after} {steps}.',
  after: 'After this:',

  // How far along: beside a bar, or twelve cells for the months of a year.
  days: plural({ one: '{n} day', other: '{n} days' }),
  months: plural({ one: '{n} month', other: '{n} months' }),
  monthsOnFile: '{n} of 12 months on file',
  aYear: 'A year',
  sorted: '{share} sorted',
  cameIn: '{amount} in',
  wentOut: '{amount} out',

  toGo: '{gap} to go.',
  monthsToGo: plural({ one: '{n} month to go.', other: '{n} months to go.' }),

  // What a check reads did not load.
  reloadIt: select({
    accounts: 'Reload your accounts',
    portfolio: 'Reload your portfolio',
  }),
  reloadItThen: select({
    accounts: 'reload your accounts',
    portfolio: 'reload your portfolio',
  }),
  accountsUnread: select({
    cushion: "They didn't load, so the cushion check is waiting.",
    debt: "They didn't load, so the debt check is waiting.",
    income: "They didn't load, so the income check is waiting.",
    this: "They didn't load, so this check is waiting.",
  }),
  portfolioUnread: select({
    cushion: "It didn't load, so the cushion check is waiting.",
    debt: "It didn't load, so the debt check is waiting.",
    income: "It didn't load, so the income check is waiting.",
    this: "It didn't load, so this check is waiting.",
  }),

  addAccounts: 'Add your cash or savings accounts',
  addAccountsThen: 'add your cash or savings accounts',
  addAccountsWhy:
    'None of your accounts is a savings, cash or current account yet, so there is no cushion to count.',

  // Clear picture.
  importYearThen: 'import a year of statements',
  importRestThen: 'import the rest of your year',
  importSpending: 'Import your main spending account',
  importSpendingThen: 'import your main spending account',
  importSpendingWhy:
    "There's no spending on file yet, so {circle} has nothing to sort. Import the statements of the account you pay from.",
  importSpendingHere: "There's no spending on file yet, so there's nothing to sort.",
  sort: 'Sort the entries without a category',
  sortThen: 'sort the entries without a category',
  sortWhy: '{share} of your spending has a category; {circle} needs {asked}.',
  sortHere: 'Another {share} of your spending to sort.',

  // Paying your way. {n} is the finished months that are counted, three or more.
  closeGap: 'Close the {gap} a month gap',
  closeGapThen: 'close the {gap} a month gap',
  gapWhy: plural({
    one: 'Over your last {n} finished month, {gap} a month more went out than came in.',
    other: 'Over your last {n} finished months, {gap} a month more went out than came in.',
  }),
  gapWhyOwn: plural({
    one: 'Over your last {n} finished month, {gap} a month more went out than your own income brought in.',
    other:
      'Over your last {n} finished months, {gap} a month more went out than your own income brought in.',
  }),
  gapHere: plural({
    one: 'Over your last {n} finished month, more went out than came in.',
    other: 'Over your last {n} finished months, more went out than came in.',
  }),
  gapHereOwn: plural({
    one: 'Over your last {n} finished month, more went out than your own income brought in.',
    other: 'Over your last {n} finished months, more went out than your own income brought in.',
  }),

  // Breathing room.
  firstCushionThen: 'build a one-month cushion',

  // Solid ground. {debt} is its own name, or "A card".
  payOff: 'Compare paying {debt} off faster',
  payOffThen: 'compare faster payoff options for {debt}',
  payOffWhy: 'Costs {rate} a year. {circle} asks for no debt at 10% or more.',
  noRate: '{debt} carries {owed}',
  noRateThen: 'add an interest rate for {debt}',
  noRateWhy:
    'No interest rate is set yet, so this counts as debt at 10% or more. Add its rate in {page}.',
  rate: '{debt} costs {rate} a year',
  rateThen: 'review {debt} ({rate} interest)',
  rateWhy: 'Balance of {owed}. {circle} asks for no debt at 10% or more.',
  yearlyBillsThen: 'confirm whether you save for yearly bills',
  setAside: 'Set aside {amount} a month for yearly bills',
  setAsideThen: 'set aside {amount} a month for yearly bills',
  // Of the page called Bills.
  yearlyBillsWhy: plural({
    one: 'One yearly bill on Bills comes to {amount} a year: about {monthly} a month.',
    other: '{n} yearly bills on Bills come to {amount} a year: about {monthly} a month.',
  }),
  solidCushion: 'Grow your cushion to three months',
  solidCushionThen: 'grow your cushion to three months',
  solidCushionWhy: '{gap} to go: {liquid} you can reach, against {month} needed a month.',
  fullCushion: 'Grow your cushion to six months',
  fullCushionThen: 'grow your cushion to six months',
  fullCushionWhy: '{gap} to go. Six months is where most guides stop.',
  // The two of them, one after the other.
  cushionsThen: 'grow your cushion to three months, then to six months',

  // Room to choose.
  saveMore: 'Lift your savings rate by 1%',
  saveMoreThen: 'lift your savings rate by 1%',
  keepMore: 'Keep {amount} more a month',
  keepMoreThen: 'keep {amount} more a month',
  keepMoreWhy: '1% of what comes in, toward {circle}.',
  toTwoYears: '{gap} to two years of spending.',

  // Work optional.
  withdrawal: 'Check the withdrawal rate you plan with',
  withdrawalThen: 'check the withdrawal rate you plan with',
  withdrawalWhy: "At {rate} a year, {target} would cover what you spend. You're at {value}.",
  withdrawalHere: 'A lower rate needs more invested; a higher one, less.',

  // More than enough.
  enoughThen: 'set your long-term spending target',
  enoughWhy: '{circle} is reached. Your own number decides the last circle; there is no default.',
  ownNumber: 'Your own number: {target}',
  ownNumberThen: 'reach your own number, {target}',
  ownNumberWhy:
    "You're at {value}. At {rate} a year, {target} pays for a year of more than enough.",

  // Every circle reached.
  allReached: "You've reached all seven circles.",
  allReachedWhy: 'Every check the circles hold is met, from a year on file to your own number.',
  seeAll: 'See all seven circles',

  // A circle whose checks can't be told apart from here.
  seeCircle: 'See what {circle} still needs',
  seeCircleWhy:
    "{circle} has a check that what's on file can't settle yet. Its own view says which.",
  seeCircleHere: 'The checks below say which one is not known yet.',
} as const;

export type NextStepMessages = typeof EN;
export const NEXT_STEP = /* @__PURE__ */ defineCopy('i18n:next-step', EN);
