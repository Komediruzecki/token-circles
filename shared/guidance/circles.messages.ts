/**
 * The seven circles: what each is called, what it is in one line, and whether a person has reached it
 * (circles.ts). And what a row of the list says, with the lines over it and under it (ledger.ts).
 *
 * An amount goes in written and rounded, "€1,000", and so do a share and a rate, "12%". {circle} is a
 * circle's name, below, and {debt} and {names} are a debt and categories, as the person calls them.
 */
import { defineCopy, plural, select } from '../i18n/copy';

const NAMES = {
  1: 'Clear picture',
  2: 'Paying your way',
  3: 'Breathing room',
  4: 'Solid ground',
  5: 'Room to choose',
  6: 'Work optional',
  7: 'More than enough',
} as const;

/** What each circle is called. Named alone, in a sentence and on a step's chip. */
export const CIRCLE_NAMES = /* @__PURE__ */ defineCopy('i18n:circle-names', NAMES);

const LINES = {
  1: 'A full year of your money, sorted.',
  2: 'Your own income covers what you spend.',
  3: "A month of essentials in cash, so payday isn't a deadline.",
  4: 'Three to six months put by, and no debt at 10% or more.',
  5: 'Two years of spending set aside: room to change jobs, move or take time off.',
  6: "What you've invested could cover what you spend.",
  7: 'Your own number for more than enough.',
} as const;

/** What each circle is, in one line. */
export const CIRCLE_LINES = /* @__PURE__ */ defineCopy('i18n:circle-lines', LINES);

const STATES = {
  reached: 'Reached',
  current: "You're here",
  later: 'Later',
} as const;

/** Where a person stands with a circle. */
export const PILLS = /* @__PURE__ */ defineCopy('i18n:circle-states', STATES);

const EN = {
  // A debt with no name of its own.
  aLoan: 'A loan',
  aCard: 'A card',
  anOverdraft: 'An overdraft',
  // Under a step or a check that is about one.
  rateNote: '10% is a rule of thumb from personal-finance guides, not an official line.',

  // A row's figure where there is none.
  unread: select({
    accounts: "Couldn't read your accounts",
    portfolio: "Couldn't read your portfolio",
  }),
  noAccount: 'No account to count yet',
  nothingNeeded: 'Nothing is marked as needed every month',

  monthsOnFile: '{n} of 12 months on file',
  // {share} of the spending has a category, and {names} are categories like Other, which hold {held}.
  sorted: '{share} of spending sorted.',
  sortedAsks: '{share} of spending sorted; this circle asks for {asked}.',
  allButOther: plural({
    one: 'Every entry has a category; {names} holds {held} of spending.',
    other: 'Every entry has a category; {names} hold {held} of spending.',
  }),
  someButOther: plural({
    one: '{share} of spending has a category; {names} holds {held} of spending.',
    other: '{share} of spending has a category; {names} hold {held} of spending.',
  }),
  other: plural({
    one: '{names} holds {held} of spending.',
    other: '{names} hold {held} of spending.',
  }),

  ownIncome: 'Own income covers {share} of spending',
  inAndOut: '{cameIn} in, {wentOut} out a month.',
  inAndOutInvested:
    '{cameIn} in, {wentOut} out a month. Your investments could cover it, which counts too.',
  inAndOutSupport:
    '{cameIn} in, {wentOut} out a month. {support} a month you marked as support is left out.',
  shortAMonth: '{gap} a month short of covering what you spend.',

  daysOfEssentials: plural({
    one: '{n} day of essentials',
    other: '{n} days of essentials',
  }),
  monthsOfEssentials: plural({
    one: '{n} month of essentials',
    other: '{n} months of essentials',
  }),
  // The money in reach beside a month of what is needed, or of all that is spent.
  reach: select({
    essentials: '{liquid} you can reach, against {month} needed a month.',
    spending: '{liquid} you can reach, against {month} spent a month.',
  }),
  shortOfAMonth: select({
    essentials: '{gap} short of a month of essentials.',
    spending: '{gap} short of a month of spending.',
  }),

  // The debt that is looked at first, by its name.
  debtFirst: '{debt} at {rate} comes first.',
  debtFirstNoRate: '{debt} comes first: no rate is set for it.',
  debtUnread: "The debt check waits on your accounts, which didn't load.",
  yearlyBills: 'Yearly bills: about {amount} a month to set aside.',
  putBy: plural({ one: '{n} month put by', other: '{n} months put by' }),
  putByOfThree: '{n} of 3 months put by',

  // Money a circle asks for: how much of it there is, and the share that makes.
  some: '{value} of {target}: {share}',
  short: '{gap} short of {target}: {share}',
  twoYears: 'Two years of spending: {target}',
  twoYearsCount:
    "Counts what you've invested, plus money in reach beyond six months of essentials.",
  years: plural({
    one: '{n} year of spending: {target}',
    other: '{n} years of spending: {target}',
  }),
  yearsCount: 'Enough invested that taking {rate} a year covers what you spend.',
  ownNumber: 'Your own number',
  ownNumberIs: 'Your own number: {target}',
  askedLater: 'Asked once you reach {circle}.',
  enoughYear: 'A year of more than enough: {amount}.',

  // A row's link, read out: the circle, where the person stands with it, and its figure or its line.
  label: '{name}. {state}. {figure}.',
  labelLine: '{name}. {state}. {line}',

  // Over the rows.
  allReached: 'All seven reached',
  allReachedLine: "You've reached all seven circles.",
  here: select({
    first: "You're in the first circle: {circle}.",
    second: "You're in the second circle: {circle}.",
    third: "You're in the third circle: {circle}.",
    fourth: "You're in the fourth circle: {circle}.",
    fifth: "You're in the fifth circle: {circle}.",
    sixth: "You're in the sixth circle: {circle}.",
    seventh: "You're in the seventh circle: {circle}.",
  }),
  place: 'Circle {n} of 7',
  forNow: 'For now: {n} of 12 months',
  // The finished months there are so far.
  waiting: select({
    none: 'Your figures appear once 3 finished months are tracked.',
    one: 'Your figures appear once 3 finished months are tracked. One is so far.',
    two: 'Your figures appear once 3 finished months are tracked. Two are so far.',
  }),

  // What stands between a person and the circle they are in.
  notFirm: "Circles firm up once a full year is here. For now, here's what we can see.",
  checksUnread: select({
    accounts:
      "Your accounts didn't load, so the checks that read them are waiting. Reload to try again.",
    portfolio:
      "Your portfolio didn't load, so the checks that read it are waiting. Reload to try again.",
  }),
  answersAwaited: plural({
    one: 'One check waits on your answer.',
    other: '{n} checks wait on your answers.',
  }),
  nothingInReach:
    'None of your accounts holds money you can reach yet, so the cushion checks are waiting.',
  toSort: '{share} of your spending has a category. {circle} needs {asked}.',
  toAMonth: '{gap} to a month of essentials.',
  toThreeMonths: '{gap} to three months of essentials.',
  toTwoYears: '{gap} to two years of spending.',
  debtsFirst: plural({
    one: 'One debt at 10% or more comes first.',
    other: '{n} debts at 10% or more come first.',
  }),
  toTarget: '{gap} to {target}, which at {rate} a year covers what you spend.',
  toOwnNumber: '{gap} to {target}, your own number.',
} as const;

export type LedgerMessages = typeof EN;
export const LEDGER = /* @__PURE__ */ defineCopy('i18n:circle-rows', EN);
