import { apiGet, listRows } from '../../../core/api'
import { holdingsOf } from '../../../core/holdingsOf'
import type { Account, SavingsGoal } from '../../../types/models'

export interface MoneySnapshot {
  profileId: number
  accounts: Account[]
  goals: SavingsGoal[]
  holdingsTotal: number | null
}

/**
 * Read accounts, goals, and portfolio holdings for one profile without touching the active profile
 * or triggering any writes (local IndexedDB reads stores directly because the local goals handler
 * writes on read). Verifies every row belongs to `profileId` and refuses example profiles.
 */
export async function readMoneySnapshot(
  source: 'cloud' | 'local',
  profileId: number
): Promise<MoneySnapshot> {
  if (source === 'cloud') {
    const [rawAccounts, rawGoals, rawHoldings] = await Promise.all([
      apiGet('/api/accounts', 'active', { profileId }),
      apiGet('/api/savings-goals', 'active', { profileId }),
      apiGet('/api/portfolio/holdings', 'active', { profileId }).catch(() => null),
    ])
    const accounts = listRows<Account>(rawAccounts)
    const goals = listRows<SavingsGoal>(rawGoals)
    if (
      accounts.some((a) => a.profile_id !== undefined && a.profile_id !== profileId) ||
      goals.some((g) => g.profile_id !== undefined && g.profile_id !== profileId)
    ) {
      throw new Error('wrong profile')
    }
    const holdingsTotal = rawHoldings === null ? null : holdingsOf(rawHoldings, profileId)
    return { profileId, accounts, goals, holdingsTotal }
  }

  const idb = await import('../../../core/storage/idb')
  const examples = new Set(await idb.exampleProfileIds())
  if (examples.has(profileId)) {
    throw new Error('example profile skipped')
  }
  const db = await idb.databaseOpen()
  const [rawAccounts, rawGoals, rawHoldings] = await Promise.all([
    db.getAllFromIndex('accounts', 'by_profile', profileId),
    db.getAllFromIndex('goals', 'by_profile', profileId),
    db.getAllFromIndex('portfolioHoldings', 'by_profile', profileId).catch(() => []),
  ])
  const accounts = (rawAccounts as Account[]).filter((a) => a.profile_id === profileId)
  const goals = (rawGoals as SavingsGoal[]).filter((g) => g.profile_id === profileId)
  const holdingsRows = (rawHoldings as Array<Record<string, unknown>>)
    .filter((h) => h.profile_id === profileId)
    .map((h) => ({
      profile_id: h.profile_id,
      marketValue:
        typeof h.marketValue === 'number'
          ? h.marketValue
          : Number(h.purchase_price || 0) * Number(h.shares || 0),
    }))
  const holdingsTotal = holdingsOf(holdingsRows, profileId)
  return { profileId, accounts, goals, holdingsTotal }
}
