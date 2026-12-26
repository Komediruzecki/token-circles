/** The PDF reports drawn in the browser, with their charts (clientPdfReports.ts, reportCharts.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // The four reports. {day} is the day it was made.
  monthly: 'Monthly Financial Report',
  annual: 'Annual Financial Report {year}',
  made: 'Token Circles | Generated: {day}',
  /** For the year that is running: "January to November 2026, so far". */
  madeSoFar: 'Token Circles | {months} {year}, so far | Generated: {day}',
  taxes: 'Year-End Tax Summary {year}',
  profitAndLoss: 'Year-End P&L Summary {year}',

  // The box of figures at the top of each.
  monthlySummary: 'Monthly Summary',
  annualSummary: 'Annual Summary',
  taxSummary: 'Tax Summary',
  profitAndLossSummary: 'P&L Summary',
  totalIncome: 'Total Income',
  totalExpenses: 'Total Expenses',
  netSavings: 'Net Savings',
  savingsRate: 'Savings Rate',
  rate: 'Savings Rate: {rate}',
  deductible: 'Tax-Deductible',
  notDeductible: 'Non-Deductible',

  // The charts: inside a ring, and under each.
  earned: 'earned · {month}',
  spent: 'spent · {month}',
  spentInYear: 'spent · {year}',
  incomeByCategory: 'Income by Category',
  expensesByCategory: 'Expenses by Category',
  spendingByCategory: 'Spending by Category',
  incomeAndExpenses: 'Monthly Income vs Expenses',
  runningTotal: 'Cumulative Cash Flow',
  cashFlow: 'Cash Flow',
  /** The rings past the sixth, as one. */
  others: 'Other ({count})',

  // The tables, and their columns. A column is as wide as its English needs, and a little more.
  byCategory: 'Category Breakdown',
  byMonth: 'Monthly Breakdown',
  deductibleExpenses: 'Tax-Deductible Expenses',
  otherExpenses: 'Non-Deductible Expenses',
  category: 'Category',
  noCategory: 'Uncategorized',
  month: 'Month',
  income: 'Income',
  expenses: 'Expenses',
  net: 'Net',
  balance: 'Running Balance',
  transactions: 'Transactions',
  transactionsShort: 'Txns',
  amount: 'Amount',
  share: '% of Total',
  total: 'TOTAL',

  // At the foot.
  notAdvice:
    'This report is for informational purposes only. Consult a tax professional for official tax filing.',
  profitAndLossTotal: plural({
    one: 'Total: {n} transactions | Net Savings: {net} ({rate} savings rate)',
    other: 'Total: {n} transactions | Net Savings: {net} ({rate} savings rate)',
  }),
} as const

export type PdfReportsMessages = typeof EN
export const PDF_REPORT = /* @__PURE__ */ defineCopy('i18n:pdfReports', EN)
