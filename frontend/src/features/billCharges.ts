/**
 * Which of the charges near a bill's date Mark paid offers first (GET /api/bills/:id/payments
 * answers every unlinked expense of the bill's profile in its window, nearest the date first).
 *
 * A charge is the bill's when its payee text names the bill: a word of the bill's name as a whole
 * word, or the catalogue plan or brand the bill's name is. Words every bill shares ("plan",
 * "monthly") and words under three letters name nothing. The rest stay one tap away, for a payee
 * the bank writes differently ("Rent" paid to a landlord).
 */
import { namesBillByWords, payeeFits } from '../../../shared/payeeText'
import { matchMerchant } from './subscriptionDetection'
import type { BillCharge } from '../../../shared/billPayments'

/**
 * Whether the charge's payee text names the bill: the payee pattern it learned, a word of its name
 * (shared/payeeText.ts, as the payments matcher reads it), or the catalogue plan or brand its name
 * is, which only the browser knows.
 */
export function namesBill(
  bill: { name: string; payee_pattern?: string | null },
  charge: BillCharge
): boolean {
  if (payeeFits(bill, charge) || namesBillByWords(bill.name, charge)) return true
  const text = [charge.beneficiary, charge.description, charge.payor]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' ')
  if (text === '') return false
  const merchant = matchMerchant(bill.name)
  return merchant !== null && matchMerchant(text)?.name === merchant.name
}

/** The charges whose payee names the bill, in the order they came, and the others. */
export function chargesForBill(
  bill: { name: string; payee_pattern?: string | null },
  charges: readonly BillCharge[]
): { named: BillCharge[]; others: BillCharge[] } {
  const named: BillCharge[] = []
  const others: BillCharge[] = []
  for (const charge of charges) (namesBill(bill, charge) ? named : others).push(charge)
  return { named, others }
}
