import { isMoneyAccount } from '../../../shared/accountKinds'

/**
 * The accounts money moves through, for every picker that takes a transaction, a transfer, a
 * recurring entry, an import, a person's payment or a scan: a home or a car (type `property`) is
 * no place for one. `keep` names accounts a row already uses, which stay on the list so an edit of
 * that row does not lose its account.
 */
export function moneyAccounts<T extends { id: number; type?: unknown }>(
  accounts: readonly T[],
  keep: readonly (number | null | undefined)[] = []
): T[] {
  return accounts.filter((account) => isMoneyAccount(account.type) || keep.includes(account.id))
}
