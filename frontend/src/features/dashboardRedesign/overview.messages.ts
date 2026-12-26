/** Dashboard's overview: the chart of the months, the cards below it, and the notes over the page. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // The chart, by the figure picked in the Summary.
  incomeEach: 'Income each month',
  expensesEach: 'Expenses each month',
  keptEach: 'Kept each month',
  worthStands: 'Net worth stands at {amount} across the last 12 months.',
  broughtIn: 'You brought in {amount} in {period}.',
  spent: 'You spent {amount} in {period}.',
  kept: 'You kept {kept} of {income} in {period}.',
  noHistory: 'No monthly history available for {period} yet.',

  whereItWent: 'Where it went',
  madeUp: plural({
    one: '{n} category made up {amount} in {period}.',
    other: '{n} categories made up {amount} in {period}.',
  }),
  byCategory: 'Spending by category in {period}.',
  noCategorised: 'No categorised expenses in {period} yet.',

  upcoming: 'Upcoming',
  noUpcoming: 'No upcoming bills scheduled.',
  needsYou: 'Needs you',

  recent: 'Recent entries',
  noEntries: 'No entries in {period} yet.',
  noEntriesAdd: 'No entries in {period} yet. Add the first one with the add button.',
  // An entry with neither a description nor a category.
  entry: 'Transaction',

  byDay: 'Spending by day, {year}',
  daily: 'Daily spending across {year}',
  dailyChart: 'Daily spending across {year}.',

  // Over the page.
  byTag: 'Filtered by tag: {tag}',
  tagNotHere:
    'Bills and subscriptions have no tags, so this view lists all of them. The {tag} filter applies to Overview and Spending.',
  clearTag: 'Clear',
  notRefreshed: "Couldn't refresh. You're seeing what loaded earlier.",
} as const

export type OverviewMessages = typeof EN
export const OVERVIEW = /* @__PURE__ */ defineCopy('i18n:overview', EN)
