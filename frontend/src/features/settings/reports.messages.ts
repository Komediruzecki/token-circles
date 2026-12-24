/** Settings, Data, PDF reports. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  soFar: '{year} so far: {months}.',
  failed: 'Failed to generate report',
  type: 'Report Type',
  monthly: 'Monthly Financial Report',
  annual: 'Annual Financial Report',
  tax: 'Year-End Tax Summary',
  profitAndLoss: 'Year-End Profit & Loss',
  year: 'Year',
  month: 'Month',
  allMonths: 'All Months (Full Year)',
  generating: 'Generating...',
  generate: 'Generate PDF Report',
} as const

export type ReportsMessages = typeof EN
export const REPORTS = /* @__PURE__ */ defineCopy('i18n:settings-reports', EN)
