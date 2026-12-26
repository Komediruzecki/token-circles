/**
 * Analytics. {period} is what the page shows ("November 2026"), {months} the months a chart draws
 * ("Dec 2025 to Nov 2026"), and an amount comes written, as "€1,234".
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  views: 'Analytics views',
  view: select({ overview: 'Overview', trends: 'Trends', flow: 'Flow & heatmap' }),
  selectYear: 'Select year',
  previousYear: 'Previous year',
  nextYear: 'Next year',
  scope: 'Annual analytics data scope',

  pickTag: 'Filter analytics by tag',
  allTags: 'All tags',
  byTag: 'Filtering analytics by tag #{tag}.',
  tagged: 'View tagged transactions',
  clearTag: 'Clear',

  nothing: 'No analytics data for {period}',
  nothingYet:
    'Record or import transactions for {period} to see monthly income, spending breakdown, and daily spending intensity.',
  openTransactions: 'Open Transactions',

  // The four figures.
  summary: 'Annual summary',
  incomeIn: 'Income ({year})',
  expensesIn: 'Expenses ({year})',
  average: '{amount} / mo avg',
  // {amount} has its sign: "+€300 vs 2025".
  versus: '{amount} vs {period}',
  periodBefore: 'the period before',
  onTrack: 'Target {target} · on track',
  belowTarget: 'Target {target} · below target',

  // Overview.
  monthly: 'Monthly income vs expenses',
  keptInYear: 'You kept {amount} across 12 months in {year}, averaging {average} a month.',
  kept: 'You kept {amount} in {period}.',
  keptEach: 'You kept {amount} in {period}, averaging {average} a month.',
  // After one of those two, when the chart draws other months than the figures count.
  chartShows: 'The chart shows {months}.',
  monthlyChart: 'Monthly income versus expenses for {months}',
  whereItWent: 'Where it went',
  topOfYear: plural({
    one: 'Top {n} category accounts for {share} of your {amount} annual spending.',
    other: 'Top {n} categories account for {share} of your {amount} annual spending.',
  }),
  topOfPeriod: plural({
    one: 'Top {n} category accounts for {share} of your {amount} spending in {period}.',
    other: 'Top {n} categories account for {share} of your {amount} spending in {period}.',
  }),
  noCategorised: 'No categorized spending recorded in {period}.',
  topChart: 'Top spending categories in {period}',
  daily: 'Daily spending',
  dailyIn: 'Daily spending, {year}',
  wholeYears: 'Heatmaps show whole years, so this one shows {year}.',
  dailyChart: 'Daily spending heatmap for {year}',

  // Trends.
  about: 'About {title}',
  netKept: 'Monthly net kept',
  netKeptIn: 'Monthly net kept, {months}',
  netKeptHow:
    'Months you kept money rise above zero. Months you spent more than you earned drop below it.',
  netKeptChart: 'Monthly net kept across {months}',
  netKeptName: 'Net kept',
  quarterlyRate: 'Quarterly savings rate',
  quarterlyRateHow: 'The dashed line on each bar marks the {target} savings target.',
  target: '{target} target',
  quarterly: 'Quarterly cash-flow summary',
  quarter: 'Quarter',
  // A quarter, and one that the chart draws in part: "Q1 2025 (Mar)", "Q3 2025 (Jul–Aug)".
  quarterOf: 'Q{n} {year}',
  quarterMonth: 'Q{n} {year} ({month})',
  quarterMonths: 'Q{n} {year} ({first}–{last})',

  // Flow & heatmap.
  flow: 'Cash flow',
  flowIn: 'Cash flow, {period}',
  flowLoading: 'Loading the cash flow.',
  noFlow: 'No cash-flow activity in {period}.',
  flowNoIncome: 'No income in {period}. {spent} out, from savings.',
  flowOverspent: '{income} in, {spent} out, {left} from savings.',
  flowKept: '{income} in, {spent} out, {left} kept.',
  flowSpending: 'Spending {amount}',
  flowIncome: 'Income {amount}',
  flowChart: 'Cash flow for {period}',
  flowSide: select({ left: 'Where it came from', right: 'Where it went' }),
  flowFewer: select({ left: 'Show fewer sources', right: 'Show fewer categories' }),
  // A row of the chart read aloud, and the row that folds the small ones: "4 more, €120 together, 3%".
  flowRow: '{name}, {amount}, {share}',
  flowFolded: '{name}, {amount} together, {share}',

  // A day of the heatmap.
  day: 'Spending on {date}',
  closeDay: 'Close day details',
  dayEntries: 'Daily entries',
  dayLoading: 'Loading entries...',
  dayNothing: 'No expense entries recorded on {date}.',
  // An entry with neither words nor a category.
  expense: 'Expense',
} as const

export type AnalyticsMessages = typeof EN
export const ANALYTICS = /* @__PURE__ */ defineCopy('i18n:analytics', EN)
