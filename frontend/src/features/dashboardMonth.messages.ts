/** Dashboard's month in week one, and what a change is against (dashboardMonth.ts). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  empty: '{month} has no entries yet. Showing {shown}.',
  // {than} is a month cut short ("Oct"), or its first days ("1–14 Oct").
  against: 'vs {than}',
} as const

export type DashboardMonthMessages = typeof EN
export const DASHBOARD_MONTH = /* @__PURE__ */ defineCopy('i18n:dashboard-month', EN)
