import { apiGet, getLocalCurrency, listRows } from '../../../core/api'
import { normalizeCurrencyCode } from '../../../core/currencies'
import type { Category, TransactionEssential } from '../../../types/models'

export interface ProfileSnapshot {
  profileId: number
  currency: string
  entries: TransactionEssential[]
  categories: Category[]
}

/**
 * Read one profile's raw entries and categories without touching the app's stored active profile.
 * Verifies every returned row belongs to `profileId` (defending against Worker fallback reads).
 */
export async function readProfileSnapshot(
  source: 'cloud' | 'local',
  profileId: number
): Promise<ProfileSnapshot> {
  if (source === 'cloud') {
    const [rows, cats, settings] = await Promise.all([
      apiGet('/api/transactions/essentials', 'active', { profileId }),
      apiGet('/api/categories', 'active', { profileId }),
      apiGet<{ currency?: string }>('/api/settings', 'active', { profileId }),
    ])
    const entries = listRows<TransactionEssential>(rows)
    const categories = listRows<Category>(cats)
    if (
      entries.some((r) => r.profile_id !== profileId) ||
      categories.some((c) => c.profile_id !== undefined && c.profile_id !== profileId)
    ) {
      throw new Error('wrong profile')
    }
    const currency = normalizeCurrencyCode(settings?.currency, getLocalCurrency())
    return { profileId, currency, entries, categories }
  }

  const idb = await import('../../../core/storage/idb')
  const examples = new Set(await idb.exampleProfileIds())
  if (examples.has(profileId)) {
    throw new Error('example profile skipped')
  }
  const db = await idb.databaseOpen()
  const [rawEntries, rawCategories] = await Promise.all([
    db.getAllFromIndex('transactions', 'by_profile', profileId),
    db.getAllFromIndex('categories', 'by_profile', profileId),
  ])
  const entries = (rawEntries as TransactionEssential[]).filter((r) => r.profile_id === profileId)
  const categories = (rawCategories as Category[]).filter(
    (c) => c.profile_id === undefined || c.profile_id === profileId
  )
  return {
    profileId,
    currency: getLocalCurrency(),
    entries,
    categories,
  }
}
