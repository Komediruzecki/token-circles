/** The months a report covers. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  months: '{first} to {last}',
} as const

export type ReportSpanMessages = typeof EN
export const REPORT_SPAN = /* @__PURE__ */ defineCopy('i18n:report-span', EN)
