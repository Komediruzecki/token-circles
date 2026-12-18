/**
 * The bill list, `GET /api/bills`, read once between two writes for the Dashboard: its
 * Subscriptions focus (SubscriptionsView.tsx) and the Activity feeds the Dashboard refreshes once
 * its figures are in (activityStore.ts) both list the bills, and each asking for itself sent the
 * request twice after every write (tests/release s02 2.9b, s02b 2.17). `sharedRead` in
 * core/dataVersions.ts hands the second reader the first one's answer.
 *
 * The answer joins each bill's category, and a bill's payment is a transaction: a write to bills,
 * categories or transactions asks again. `round` is the Dashboard's Refresh: a new round asks
 * again too, as a write does.
 */
import { untrack } from 'solid-js'
import { api } from '../../core/api'
import { profileReadScope } from '../../core/apiProfileScope'
import { getProfileVersion } from '../../core/appStore'
import { sharedRead } from '../../core/dataVersions'
import { getStorageMode } from '../../core/storage/storageFactory'
import type * as Models from '../../types/models'

export const BILLS_PATH = '/api/bills'

export function dashboardBills(round: number): Promise<Models.Bill[]> {
  const scope = untrack(() =>
    JSON.stringify([getStorageMode(), profileReadScope(), getProfileVersion(), round])
  )
  return sharedRead(BILLS_PATH, scope, ['bills', 'categories', 'transactions'], () =>
    api.getBills()
  )
}
