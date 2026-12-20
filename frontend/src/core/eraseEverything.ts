/**
 * Erasing everything (Settings, Danger Zone) and deleting the account, with what waits on this
 * device for them.
 *
 * Both take the tombstones of deleted keys with them (worker migration 0064: nothing of the
 * profiles is left behind). A quick entry waiting on this device (core/entryQueue.ts) whose first
 * send had landed would then find neither its row nor a tombstone, and its resend would put it
 * back into the erased profile. So once the Worker has erased, this device drops its waiting
 * entries too. An entry waiting on another device is out of reach: it can still come back there.
 *
 * Local-first keeps no waiting entries (its own runtime always answers), so there is nothing to
 * drop there; the erase alone is the whole of it.
 */
import { apiFetch } from './apiFetch'
import { entryQueueWrites } from './entryQueue'

/** Drop every entry the signed-in account has waiting on this device, in every tab. */
export async function dropWaitingEntriesHere(): Promise<void> {
  const writes = await entryQueueWrites().catch(() => null)
  writes?.dropAllWaitingEntries()
}

/** DELETE /api/clear-all; once it answers ok, this device's waiting entries go too. */
export async function eraseEverything(): Promise<Response> {
  const answer = await apiFetch('/api/clear-all', { method: 'DELETE', credentials: 'include' })
  if (answer.ok) await dropWaitingEntriesHere()
  return answer
}
