/** Settings, Data, PDF reports. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  soFar: '{year} so far: {months}.',
  failed: 'Failed to generate report',
  type: 'Report type',
  monthly: 'Monthly financial report',
  annual: 'Annual financial report',
  tax: 'Year-end tax summary',
  profitAndLoss: 'Year-end profit & loss',
  year: 'Year',
  month: 'Month',
  allMonths: 'All months (full year)',
  generating: 'Generating...',
  generate: 'Generate PDF report',
} as const

export type ReportsMessages = typeof EN
export const REPORTS = /* @__PURE__ */ defineCopy('i18n:settings-reports', EN)
