/**
 * Why a retirement goal (retirementGoalSchema.ts) or a plan (retirementPlanSchema.ts) is refused: a form
 * shows it under the field, a summary joins several. And the names a new plan starts with.
 */
import { defineCopy } from './i18n/copy';

const GOAL = {
  name: 'Give the goal a name.',
  // RETIREMENT_GOAL_NAME_MAX.
  nameLength: 'Keep the name to 100 characters or fewer.',
  target: 'Enter the amount you want to retire with.',
  targetNumber: 'Enter the target as a number, like 750000.',
  targetPositive: 'Enter a target more than zero.',
  cents: 'Use at most two decimal places, like 250.50.',
  amountMax: 'Enter an amount below one trillion.',
  current: 'Enter what you have saved as a number of zero or more, like 42000, or leave it blank.',
  monthly:
    'Enter the monthly contribution as a number of zero or more, like 500, or leave it blank.',
  deadline: 'Enter a real date, written like 2050-01-01, or leave it blank.',
  // RETIREMENT_AGE_MIN and RETIREMENT_AGE_MAX.
  currentAge: 'Enter your age as a whole number from 18 to 100.',
  retirementAge: 'Enter the age you want to retire at, a whole number from 18 to 100.',
  returnRate: 'Enter the return you expect each year, like 7, or 0 for none.',
  returnNumber: 'Enter the return as a number, like 6.5.',
  // RETIREMENT_RETURN_MAX.
  returnRange: 'Enter a return from 0 to 20.',
  notes: 'Write the notes as text.',
} as const;

const PLAN = {
  mode: 'Choose simple or advanced.',
  flag: 'Choose on or off.',
  birthMonth: 'Choose the month and year you were born, or leave it blank.',
  lifeExpectancyAge: 'Enter an age from 40 to 120, in whole years.',
  netWorth: 'Enter your net worth as a number below one trillion, like 25000.',
  monthlyContribution: 'Enter what you put away each month as a number, like 500.',
  monthlyIncome: 'Enter your monthly income as a number of zero or more, like 3000.',
  monthlyExpenses: 'Enter your monthly spending as a number of zero or more, like 2000.',
  annualRaisePct: 'Enter a yearly pay rise from -50 to 100 percent, like 2.',
  annualReturnPct: 'Enter a yearly return from -50 to 50 percent, like 7.',
  annualInflationPct: 'Enter inflation from 0 to 50 percent, like 2.5.',
  safeWithdrawalRatePct: 'Enter a withdrawal rate from 0.1 to 20 percent, like 4.',
  cents: 'Use at most two decimal places, like 2.75.',
  list: 'Send this as a list.',
  stepMonth: 'Choose the month this pay starts.',
  stepAmount: 'Enter the monthly income from then as a number of zero or more, like 3500.',
  periodMonth: 'Choose the month this spending starts.',
  periodEnd: 'Choose an end on or after the start, or leave it ongoing.',
  periodAmount:
    'Enter the extra monthly spending as a number, like 300, or below zero for a saving.',
  assetName: 'Give this part of your portfolio a name.',
  assetWeight: 'Enter a share from 0 to 100, in whole percent.',
  assetReturn: 'Enter a yearly return from -50 to 50 percent, like 4.',
  lifestyleName: 'Give this lifestyle a name.',
  lifestyleSpend: "Enter what this lifestyle costs a month in today's money, more than zero.",
} as const;

/** The lifestyles the app names. A name is the person's from the first save on. */
const START = {
  // Before there are three months of entries to tell what the person spends.
  retirement: 'Retirement',
  // At what they spend now.
  asNow: 'Current lifestyle',
  // One whose name was taken out. {n} is its place in the list.
  numbered: 'Lifestyle {n}',
} as const;

export type RetirementGoalMessages = typeof GOAL;
export type RetirementPlanMessages = typeof PLAN;
export type FirstLifestyleMessages = typeof START;
export const RETIREMENT_GOAL_MESSAGES = /* @__PURE__ */ defineCopy('i18n:retirement-goal', GOAL);
export const RETIREMENT_PLAN_MESSAGES = /* @__PURE__ */ defineCopy('i18n:retirement-plan', PLAN);
export const FIRST_LIFESTYLE = /* @__PURE__ */ defineCopy('i18n:first-lifestyle', START);
