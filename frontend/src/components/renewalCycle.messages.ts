/** The wheel of a month's renewals (RenewalCycle.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  about: 'Subscription renewals this month, total {total}',
  today: 'Today',
  /** {day} is the day of the month. */
  one: '{name}: {amount} · renews day {day}',
  perMonth: 'per month',
} as const

export type RenewalCycleMessages = typeof EN
export const RENEWALS = /* @__PURE__ */ defineCopy('i18n:renewalCycle', EN)
