/**
 * Frequency math for subscriptions (Bills → Subscriptions view). The monthly equivalent lives in
 * shared/subscriptionMath.ts, which the circles' subscription card reads too; the per-period
 * suffix a card shows is the screen's own.
 */
import { FREQUENCY } from './subscriptionMath.messages'

export { monthlyEquivalent } from '../../../shared/subscriptionMath'

const FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'annual'] as const

/** "monthly" for one the forms do not offer, as the totals read it. */
function known(frequency?: string | null): (typeof FREQUENCIES)[number] {
  const asked = (frequency ?? 'monthly').toLowerCase()
  return FREQUENCIES.find((one) => one === asked) ?? 'monthly'
}

/** Compact per-period suffix for a subscription card, e.g. the "mo" in "€9.99/mo". */
export const frequencySuffix = (frequency?: string | null): string =>
  FREQUENCY.short(known(frequency))

/** A bill's frequency in words. */
export const frequencyLabel = (frequency?: string | null): string =>
  FREQUENCY.name(known(frequency))
