/**
 * A circle's own view (circleView.ts): its checks, what each needs and what it waits on, and the
 * person's numbers behind them.
 *
 * An amount goes in written, "€1,000", and so do a share, "12%", and a month, "August 2026".
 */
import { defineCopy, plural, select } from '../i18n/copy';

const EN = {
  state: select({ met: 'Met', 'not-yet': 'Not yet', 'not-known': 'Not known yet' }),
  // Over the checks: how many of them the circle needs. {n} is the optional ones.
  needsOne: 'It needs this one.',
  needsBoth: 'It needs both of these.',
  needsAll: plural({ one: 'It needs {n} of these.', other: 'It needs all {n} of these.' }),
  needsSome: plural({
    one: 'It needs {required} of these, and {n} more is optional.',
    other: 'It needs {required} of these, and {n} more are optional.',
  }),
  neededFor: 'Needed to reach {circle}',

  // What a check that is not known waits on.
  answerAwaited: 'Waiting on your answer',
  unread: select({
    accounts: "Your accounts didn't load",
    portfolio: "Your portfolio didn't load",
  }),
  monthsAwaited: 'Known once 3 finished months are tracked',
  askedLater: 'Asked once you reach {circle}',

  // The checks, and what each needs.
  yearOnFile: 'A year on file',
  aMonthCounts: plural({
    one: 'A month counts once it holds {n} entry.',
    other: 'A month counts once it holds {n} entries.',
  }),
  sorted: 'Spending sorted',
  sortedNeeds: 'A category on {asked} of your spending.',
  sortedNeedsToGo: 'A category on {asked} of your spending. {share} to go.',
  ownIncome: 'Own income covers spending',
  ownIncomeInvested:
    'Your investments could cover what you spend, which counts as paying your way.',
  ownIncomeShort: '{gap} a month short of covering what you spend.',
  noAccount: 'None of your accounts is a savings, cash or current account yet.',
  toGo: '{gap} to go.',
  oneMonth: 'A month of essentials',
  threeMonths: 'Three months of essentials',
  threeMonthsMet: '{amount} is three months.',
  threeMonthsNeeds: '{amount} would be three months.',
  threeMonthsToGo: '{amount} would be three months. {gap} to go.',
  sixMonths: 'Six months of essentials',
  sixMonthsMet: '{amount} is six months. Six is where most guides stop.',
  sixMonthsNeeds: '{amount} would be six months. Six is where most guides stop.',
  sixMonthsToGo: '{amount} would be six months. {gap} to go. Six is where most guides stop.',
  freeMoney: 'Free money',
  yourAnswer: 'Your answer: {answer}.',
  // A debt by its own name, or "A card".
  noDebt: 'No debt at 10% or more',
  debtNoRate: '{debt} has no rate set, so it counts as 10% or more.',
  debtOver: '{debt} is at 10% or more.',
  cardNew: '{debt} has been here since {month}, too short to show whether you carry its balance.',
  cardFew: '{debt} has too few entries to show whether you carry its balance.',
  noDebts: 'No loans or cards on file.',
  debtsUnder: 'Your loans and cards are under 10% a year, or carry nothing.',
  yearlyBills: 'Yearly bills set aside',
  twoYears: 'Two years of spending set aside',
  twoYearsNeeds:
    "Counts what you've invested, plus money in reach beyond six months of essentials.",
  twoYearsToGo:
    "Counts what you've invested, plus money in reach beyond six months of essentials. {gap} to go.",
  invested: 'Investments that could cover your spending',
  investedNeeds: 'Enough invested that your yearly withdrawal covers what you spend.',
  investedToGo: 'Enough invested that your yearly withdrawal covers what you spend. {gap} to go.',
  ownNumber: 'Your own number',

  // Your numbers.
  averages: 'Averages over {from} to {to}. Balances as of today.',
  averagesLater: 'Averages appear once 3 finished months are tracked. Balances as of today.',
  notKnown: 'Not known yet',
  none: 'None',
  notSet: 'Not set',
  months: 'Months on file',
  monthsOf: '{n} of 12',
  uncategorised: 'Spending without a category',
  entries: plural({ one: '{n} entry', other: '{n} entries' }),
  onlyIn: 'Only spending in {month} counts here.',
  onlyFrom: 'Only spending from {from} to {to} counts here.',
  income: 'Income a month',
  own: 'Own income a month',
  ownWithout: 'Without the {amount} a month you marked as support.',
  spending: 'Spending a month',
  inReach: 'Money you can reach',
  noAccountYet: 'No account to count yet',
  // Where the money in reach is, once it is in more than one of the three.
  parts: select({
    savingsCurrent:
      'Savings {savings}, current accounts at their lowest in the last 30 days {current}.',
    savingsCash: 'Savings {savings}, cash {cash}.',
    currentCash: 'Current accounts at their lowest in the last 30 days {current}, cash {cash}.',
    all: 'Savings {savings}, current accounts at their lowest in the last 30 days {current}, cash {cash}.',
  }),
  onlyCurrent: 'Your current accounts at their lowest in the last 30 days.',
  essentials: 'Needed every month',
  unsure: plural({
    one: '{n} category counts as needed because nothing says otherwise. Choose what you need every month.',
    other:
      '{n} categories count as needed because nothing says otherwise. Choose what you need every month.',
  }),
  debts: 'Debts',
  debtsAre: '{debts}.',
  debtIs: '{debt} {owed}',
  debtAt: '{debt} {owed} at {rate}',
  put: 'Invested',
  putNote: 'Holdings at what you paid for them.',
  beyond: 'Money in reach beyond six months',
  twoYearsOf: 'Two years of spending',
  aYearOf: 'A year of spending',
  withdrawal: 'Withdrawal rate',
  changeIt: 'Change it on Retirement',
  yourNumber: 'Your number',
  aYear: '{amount} a year',
  target: 'Target',
} as const;

export type CircleViewMessages = typeof EN;
export const CIRCLE_VIEW = /* @__PURE__ */ defineCopy('i18n:circle-view', EN);
