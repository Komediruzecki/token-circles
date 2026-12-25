/**
 * What Record money knows about a person (RecordMoneySheet.tsx): what can have happened between you two,
 * which way the money went, and the balance a repayment settles. Pure, so it is tested on its own.
 */
import type { CurrencyOpenBalance, LoanRole } from '../../../../shared/peopleLedger'

export type MoneyKind = 'lent' | 'borrowed' | 'they-repaid' | 'you-repaid'

/**
 * What can have happened, the likeliest first: what settles the largest balance, more of the same, and
 * then the other two. With nothing open there is nothing to repay.
 */
export function kindsFor(balances: readonly CurrencyOpenBalance[]): readonly MoneyKind[] {
  const largest = balances[0]
  if (!largest) return ['lent', 'borrowed']
  return largest.open > 0
    ? ['they-repaid', 'lent', 'borrowed', 'you-repaid']
    : ['you-repaid', 'borrowed', 'lent', 'they-repaid']
}

/** Whether the money went from you to them. */
export const goesOut = (kind: MoneyKind): boolean => kind === 'lent' || kind === 'you-repaid'

/** The role the entry is saved with (shared/peopleLedger.ts). */
export function roleOf(kind: MoneyKind): LoanRole {
  return kind === 'lent' || kind === 'borrowed' ? kind : 'repaid'
}

/** The balances a repayment of this kind settles, the largest first. A loan settles none. */
export function settledBy(
  kind: MoneyKind,
  balances: readonly CurrencyOpenBalance[]
): CurrencyOpenBalance[] {
  if (kind === 'they-repaid') return balances.filter((balance) => balance.open > 0)
  if (kind === 'you-repaid') return balances.filter((balance) => balance.open < 0)
  return []
}
