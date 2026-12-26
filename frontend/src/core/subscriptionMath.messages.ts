/** How often a bill or a subscription comes (subscriptionMath.ts). */
import { defineCopy, select } from '../../../shared/i18n/copy'

const EN = {
  name: select({
    daily: 'Daily',
    weekly: 'Weekly',
    biweekly: 'Biweekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
    annual: 'Yearly',
  }),
  /** After an amount and a stroke: "€9.99/mo". */
  short: select({
    daily: 'day',
    weekly: 'wk',
    biweekly: 'biwk',
    monthly: 'mo',
    yearly: 'yr',
    annual: 'yr',
  }),
} as const

export type FrequencyMessages = typeof EN
export const FREQUENCY = /* @__PURE__ */ defineCopy('i18n:frequency', EN)
