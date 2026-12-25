/**
 * What a loan row says of itself, in words: which way the money went, and what was open once it had. A plus
 * and a minus, or green and red, read either way round here: money you lend leaves your account and is
 * still yours.
 */
import { formatCurrency } from '../../core/api'
import { PANEL } from './personPanel.messages'
import type { PersonLedgerRow } from '../../../../shared/peopleLedger'

/** "You lent", "Repaid to you". A row with no role, or one its side denies, says the side alone. */
export function whatHappened(row: PersonLedgerRow): string {
  const out = row.type !== 'income'
  if (row.source === 'forgiven') return PANEL.forgivenRow
  if (row.source === 'household_transfer') return out ? PANEL.transferOut : PANEL.transferIn
  if (row.loan_role === 'repaid') return out ? PANEL.youRepaid : PANEL.repaidToYou
  if (row.loan_role === 'lent' && out) return PANEL.youLent
  if (row.loan_role === 'borrowed' && !out) return PANEL.youBorrowed
  return out ? PANEL.moneyOut : PANEL.moneyIn
}

/** What was open with the person once the row was in. */
export function openAfter(row: PersonLedgerRow): string {
  if (Math.abs(row.open_after) < 0.005) return PANEL.afterSettled
  const amount = formatCurrency(Math.abs(row.open_after), row.currency)
  return row.open_after > 0 ? PANEL.afterOwesYou({ amount }) : PANEL.afterYouOwe({ amount })
}
