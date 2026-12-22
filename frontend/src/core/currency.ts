/**
 * Currency helpers.
 *
 * The app reports every transaction in the user's single base currency — the
 * localStorage `localCurrency` setting (default EUR, see getLocalCurrency). A
 * transaction keeps its ORIGINAL `amount` in its own `currency`, plus
 * `amount_local`: that value already converted to the base currency at import
 * time. Reporting (totals, charts, the primary displayed value) always uses the
 * base-currency value; the original is shown only as secondary context.
 */
import { convertWithStaticRates } from '../../../shared/transactionPageRequest'
import { getLocalCurrency } from './api'
import { normalizedTransactionAmount } from './transactionAmount'

export interface AmountFields {
  amount: number
  amount_local?: number | null
  currency?: string | null
}

/**
 * Convert an amount from one currency to another using the static table of approximate rates
 * (shared/transactionPage.ts, EUR_PER_UNIT), which the Worker's page totals estimate with too.
 * Only a LAST-RESORT estimate for a foreign-currency row that has no amount_local; such rows are
 * flagged (isEstimatedBaseValue) so the user knows the value is approximate.
 * Returns null when either currency is unknown (caller then keeps the raw amount).
 */
export function convertToBase(amount: number, from: string, base: string): number | null {
  return convertWithStaticRates(amount, from, base)
}

/**
 * The transaction's value in the user's base currency.
 * Prefers amount_local (mirrors the worker's COALESCE(amount_local, amount)); if a
 * foreign-currency row has none, falls back to a static-table estimate, then the raw
 * amount. Rows that fall through to an estimate are flagged (isEstimatedBaseValue).
 */
export function txBaseValue(tx: AmountFields, base: string = getLocalCurrency()): number {
  if (typeof tx.amount_local === 'number' && Number.isFinite(tx.amount_local)) {
    return normalizedTransactionAmount(tx)
  }
  const amount = normalizedTransactionAmount(tx)
  if (!tx.currency || tx.currency === base) return amount
  return convertToBase(amount, tx.currency, base) ?? amount
}

/**
 * True when the value shown is an approximate FX estimate rather than a real
 * conversion — a foreign-currency row that arrived without amount_local. The UI
 * surfaces a warning indicator for these.
 */
export function isEstimatedBaseValue(tx: AmountFields, base: string = getLocalCurrency()): boolean {
  return typeof tx.amount_local !== 'number' && !!tx.currency && tx.currency !== base
}

/**
 * True when the row carries a converted value from a different original currency,
 * i.e. there is a meaningful "original amount" worth surfacing (e.g. as a tooltip).
 */
export function hasForeignOriginal(tx: AmountFields): boolean {
  return typeof tx.amount_local === 'number' && !!tx.currency && tx.currency !== getLocalCurrency()
}

/**
 * A short "original amount + currency" label for the secondary display, e.g.
 * "19.00 HRK". Returns '' when there is no distinct original to show.
 */
export function originalAmountLabel(tx: AmountFields): string {
  if (!hasForeignOriginal(tx)) return ''
  const n = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(tx.amount))
  return `${n} ${tx.currency}`
}
