/**
 * The charges "This is a loan payment" binds, read from the Transactions page's rows: kept apart
 * from the binding (loanPaymentBinding.ts), which the button loads on demand, so the pages that
 * offer the action carry only this.
 */
import { KUNA_PER_EURO } from '../../../../shared/loanHistory/types'

/** A charge the bank took for the loan, as the binding reads it. */
export interface PaymentCharge {
  id: number
  date: string
  /** What it took, a positive amount. */
  amount: number
  /** What it counts toward the loan, where that is not `amount`: a kuna charge in euros. */
  counts?: number
  profile_id: number
  account_id?: number | null
  category_id?: number | null
  description?: string | null
  beneficiary?: string | null
  payor?: string | null
}

/** The charges a source binds: the one picked, the same payment's others, and the payee's name. */
export interface ChargesPick {
  charge: PaymentCharge
  others: PaymentCharge[]
  /** The scan's name for the find, in place of the charge's own text. */
  payee?: string
}

/** A transaction as the Transactions page holds one, read as a charge: expenses only. */
export function chargeOfTransaction(tx: {
  id: number
  type: string
  date: string
  amount: number
  amount_local?: number | null
  currency?: string | null
  profile_id: number
  account_id?: number | null
  category_id?: number | null
  description?: string | null
  beneficiary?: string | null
  payor?: string | null
}): PaymentCharge | null {
  if (tx.type !== 'expense' || !Number.isInteger(tx.id)) return null
  return {
    id: tx.id,
    date: tx.date.slice(0, 10),
    amount: Math.abs(tx.amount_local ?? tx.amount),
    ...(tx.currency?.toUpperCase() === 'HRK'
      ? { counts: Math.round((Math.abs(tx.amount) / KUNA_PER_EURO) * 100) / 100 }
      : {}),
    profile_id: tx.profile_id,
    account_id: tx.account_id ?? null,
    category_id: tx.category_id ?? null,
    description: tx.description ?? null,
    beneficiary: tx.beneficiary ?? null,
    payor: tx.payor ?? null,
  }
}

/**
 * The charges a bulk selection binds: every one an expense of one profile, else none, so a bulk
 * bind never mixes profiles. The latest is the chosen one.
 */
export function bulkCharges(
  txs: readonly Parameters<typeof chargeOfTransaction>[0][]
): { charge: PaymentCharge; others: PaymentCharge[] } | null {
  const charges = txs.map(chargeOfTransaction)
  if (charges.length === 0 || charges.some((c) => c === null)) return null
  const all = charges as PaymentCharge[]
  if (new Set(all.map((c) => c.profile_id)).size !== 1) return null
  const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  return { charge: sorted[0]!, others: sorted.slice(1) }
}
