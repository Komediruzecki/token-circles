/**
 * The badge store's read of the charges that pay a bill or a loan, loaded on demand on every first
 * screen (core/achievementsStore.ts). A module of its own, imported by nothing else, so the build
 * makes it a chunk of its own that the offline shell can name (shellChunks.ts SHELL_CHUNKS): beside
 * linksOf, which the subscription scan also imports, it became part of a chunk the build shared
 * between the two, which the shell cannot name.
 */
import { apiGet } from '../core/api'
import { linksOf } from './billLinks'
import type { PaidBy } from './billLinks'

/** The active profile's charges that pay a bill or a loan. A failed read is none: what reads them goes on. */
export async function loadBillLinks(): Promise<Map<number, PaidBy>> {
  try {
    return linksOf(await apiGet('/api/bills/linked-transactions'))
  } catch {
    return new Map()
  }
}
