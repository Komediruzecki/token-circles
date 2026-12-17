/**
 * Which of the charges near a bill's date Mark paid offers first (GET /api/bills/:id/payments
 * answers every unlinked expense of the bill's profile in its window, nearest the date first).
 *
 * A charge is the bill's when its payee text names the bill: a word of the bill's name as a whole
 * word, or the catalogue plan or brand the bill's name is. Words every bill shares ("plan",
 * "monthly") and words under three letters name nothing. The rest stay one tap away, for a payee
 * the bank writes differently ("Rent" paid to a landlord).
 */
import { normalizeMerchantText } from './chargePatterns'
import { matchMerchant } from './subscriptionDetection'
import type { BillCharge } from '../../../shared/billPayments'

/** Words in bill names that say nothing about who is paid. */
const NAMES_NOBODY = new Set([
  'and',
  'annual',
  'basic',
  'bill',
  'family',
  'for',
  'membership',
  'monthly',
  'payment',
  'plan',
  'plus',
  'premium',
  'pro',
  'standard',
  'subscription',
  'the',
  'yearly',
])

/** The words of a bill's name that name a payee. */
function nameWords(name: string): string[] {
  return normalizeMerchantText(name)
    .split(' ')
    .filter((word) => word.length >= 3 && !NAMES_NOBODY.has(word) && !/^\d+$/.test(word))
}

/** A charge's payee text: what the bank wrote about who was paid, and the description. */
function chargeText(charge: BillCharge): string {
  return [charge.beneficiary, charge.description, charge.payor]
    .filter((text): text is string => typeof text === 'string' && text.trim() !== '')
    .join(' ')
}

/** Whether the charge's payee text names the bill. */
export function namesBill(bill: { name: string }, charge: BillCharge): boolean {
  const text = chargeText(charge)
  if (text === '') return false
  const words = new Set(normalizeMerchantText(text).split(' '))
  if (nameWords(bill.name).some((word) => words.has(word))) return true
  const merchant = matchMerchant(bill.name)
  return merchant !== null && matchMerchant(text)?.name === merchant.name
}

/** The charges whose payee names the bill, in the order they came, and the others. */
export function chargesForBill(
  bill: { name: string },
  charges: readonly BillCharge[]
): { named: BillCharge[]; others: BillCharge[] } {
  const named: BillCharge[] = []
  const others: BillCharge[] = []
  for (const charge of charges) (namesBill(bill, charge) ? named : others).push(charge)
  return { named, others }
}
