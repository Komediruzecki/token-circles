/**
 * Which of the charges near a bill's date Mark paid offers first (GET /api/bills/:id/payments
 * answers every unlinked expense of the bill's profile in its window, nearest the date first).
 *
 * A charge is the bill's when its payee text names the bill: a word of the bill's name as a whole
 * word, or the catalogue plan or brand the bill's name is. Words every bill shares ("plan",
 * "monthly") and words under three letters name nothing. The rest stay one tap away, for a payee
 * the bank writes differently ("Rent" paid to a landlord).
 */
import { amountFits, mayBeTheBills } from '../../../shared/billMatcher'
import { baseAmountOf } from '../../../shared/billPayments'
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

/** A bill as Mark paid reads it: what finds its charge by name, and by amount. */
export interface ChargedBill {
  name: string
  amount: number
  payee_pattern?: string | null
  amount_min?: number | null
  amount_max?: number | null
}

/**
 * The charge Mark paid has chosen before the person says, or null: the nearest that names the bill
 * at its amount, else the nearest that names it and may well be its payment at another, else the only
 * one at its amount. Of two other names at the amount it takes neither. Both are the rules charges are
 * linked and asked about by (shared/billMatcher.ts amountFits and mayBeTheBills): "Amazon Prime" of
 * 8.99 was one press from being paid by 126.10 of shopping, whose charge says Amazon as well. The payee
 * words the bill has saved come before a word of its name: they were learned from what paid it.
 * `charges` come nearest the date first.
 */
export function likelyCharge(bill: ChargedBill, charges: readonly BillCharge[]): BillCharge | null {
  const atAmount = charges.filter((charge) => amountFits(bill, baseAmountOf(charge)))
  const named = (list: readonly BillCharge[]) =>
    list.find((charge) => payeeFits(bill, charge)) ?? list.find((charge) => namesBill(bill, charge))
  // The payee words a bill has saved speak for a charge they found, and for no other: one that only
  // a word of its name or the catalogue finds is asked as if it had none.
  const mayBe = (charge: BillCharge) =>
    mayBeTheBills(
      payeeFits(bill, charge) ? bill : { ...bill, payee_pattern: null },
      charge,
      baseAmountOf(charge)
    )
  const found = named(atAmount) ?? named(charges.filter(mayBe))
  return found ?? (atAmount.length === 1 ? atAmount[0]! : null)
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
