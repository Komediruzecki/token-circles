/**
 * Dashboard's Spending (SpendingView.tsx) and its budget orbit (BudgetOrbit.tsx). {month} is
 * "November 2026", {period} is what the page shows, and an amount comes written, as "€1,234.50".
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  budgetOrbit: 'Budget orbit',
  noBudget: 'Set a budget to see what is left this month.',
  overBudget: '{amount} over the {month} budget.',
  leftInBudget: '{amount} left in your {month} budget.',
  monthly: 'Budgets are monthly. Showing {month}.',
  openBudgets: 'Open Budgets',

  pace: 'Spending pace',
  noExpenses: 'No expenses recorded for {month} yet.',
  // {n} is the days of the month so far.
  soFar: plural({
    one: 'At {average} a day over {n} day, you have spent {amount} in {month}.',
    other: 'At {average} a day over {n} days, you have spent {amount} in {month}.',
  }),
  samePace: plural({
    one: "At {average} a day over {n} day, spending matches last month's pace.",
    other: "At {average} a day over {n} days, spending matches last month's pace.",
  }),
  underPace: plural({
    one: "At {average} a day over {n} day, you are {amount} under last month's pace.",
    other: "At {average} a day over {n} days, you are {amount} under last month's pace.",
  }),
  overPace: plural({
    one: "At {average} a day over {n} day, you are {amount} over last month's pace.",
    other: "At {average} a day over {n} days, you are {amount} over last month's pace.",
  }),
  spentSoFar: 'Spent so far',
  dailyAverage: 'Daily average',
  sameDay: 'Same day last month',
  thisMonth: 'This month',
  lastMonth: 'Last month',

  byCategory: 'By category',
  againstLimits: 'Category spending against {month} limits.',
  inPeriod: 'Category spending in {period}.',
  noneInMonth: 'No budgets or category spending in {month} yet.',
  noneInPeriod: 'No category spending in {period} yet.',
  today: 'Today · day {day} of {days}',

  daily: 'Daily spending in {month}.',

  entries: 'Expense entries',
  noEntries: 'No expenses recorded in {period} yet.',
  // An entry with neither words nor a category.
  expense: 'Expense',

  // In the orbit. {n} is a day of the month.
  day: 'Day {n}',
  dayOf: 'Day {day} of {days}',
  todayIs: 'Today: day {day} of {days}',
  over: '{amount} over',
  spent: 'spent so far',
  spentOf: '{spent} of {budget}',
  leftOf: 'left of {budget}',
  nextBill: 'Next: {name} ({date})',
  bill: '{name} · {amount} · {date}',
  // The orbit read aloud: how the month stands, then the next bill.
  orbitNoBudget: 'Spent {spent} in {month} with no monthly budget set, day {day} of {days}. {bill}',
  orbitOver:
    'Spent {spent} of {budget} budget ({amount} over budget) on day {day} of {days} in {month}. {bill}',
  orbitLeft:
    'Spent {spent} of {budget} budget ({amount} remaining) on day {day} of {days} in {month}. {bill}',
  orbitBill: 'Next bill: {name} ({amount}) on {date}.',
  orbitNoBills: 'No bills due this month.',
} as const

export type SpendingMessages = typeof EN
export const SPENDING = /* @__PURE__ */ defineCopy('i18n:dashboard-spending', EN)
