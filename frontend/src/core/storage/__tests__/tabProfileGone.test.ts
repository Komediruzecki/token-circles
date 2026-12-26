import { beforeEach, describe, expect, it } from 'vitest'
import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../../../../shared/householdAccess'
import {
  activeProfileId,
  openProfile,
  profileOpenedHere,
  resetTabProfileForTests,
} from '../../apiProfileScope'
import { writeProfileIdFromHeaders } from '../handlers/helpers.js'
import { getDB, IndexedDBAdapter, ProfileGoneError } from '../idb.js'

// The profile open in this tab, deleted in another tab (or given a new id by a restore there):
// what this tab writes is refused until it hears of it, never filed on another profile. Real `idb`
// on fake-indexeddb (see src/test-setup.ts). Every name is invented.

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_had_profiles', '1')
  const db = await getDB()
  await db.clear('profiles')
  await db.clear('transactions')
  await db.add('profiles', { id: 3, name: 'Sample Home', created_at: '2026-01-01' })
  await db.add('profiles', { id: 4, name: 'Sample Cabin', created_at: '2026-01-01' })
})

/** Tab B deletes profile `id`: its store goes, and B, which had `id` last, keeps another. */
async function otherTabDeletes(id: number, opens: number): Promise<void> {
  const db = await getDB()
  await db.delete('profiles', id)
  localStorage.setItem('currentProfileId', String(opens))
  localStorage.setItem('selectedProfileIds', JSON.stringify([opens]))
}

const entry = (headers: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({
    description: 'Sample kettle',
    amount: 12,
    type: 'expense',
    date: '2026-11-14',
  }),
})

describe('a tab whose open profile is gone', () => {
  it('is refused, not moved to the first profile or to the one another tab chose', async () => {
    openProfile(3, [3])
    await otherTabDeletes(3, 4)
    const adapter = new IndexedDBAdapter()
    await expect(adapter.getCurrentProfileId()).rejects.toBeInstanceOf(ProfileGoneError)
    // Still the tab's own: it moves when its profile list comes in (App.tsx).
    expect(activeProfileId()).toBe(3)
    expect(profileOpenedHere()).toBe(true)
  })

  it('refuses a new entry through the router, as the Worker does, and files it nowhere', async () => {
    const { routeApiRequest } = await import('../localApiRouter.js')
    openProfile(3, [3])
    await otherTabDeletes(3, 4)
    const named: Record<string, string>[] = [{ 'X-Profile-Id': String(activeProfileId()) }, {}]
    for (const headers of named) {
      const reply = await routeApiRequest('/api/transactions', entry(headers))
      expect(reply.status).toBe(403)
      expect(await reply.json()).toEqual({
        error: HOUSEHOLD_ACCESS.profileGone,
        code: PROFILE_GONE,
      })
    }
    const db = await getDB()
    expect(await db.getAll('transactions')).toEqual([])
  })

  it('writes to the profile it opened, while another tab has another open', async () => {
    const { routeApiRequest } = await import('../localApiRouter.js')
    openProfile(3, [3])
    localStorage.setItem('currentProfileId', '4')
    const reply = await routeApiRequest(
      '/api/transactions',
      entry({ 'X-Profile-Id': String(activeProfileId()) })
    )
    expect(reply.status).toBeLessThan(300)
    const db = await getDB()
    expect((await db.getAll('transactions')).map((row) => row.profile_id)).toEqual([3])
  })

  it('refuses a request built before the tab moved, which names the profile that went', async () => {
    const { routeApiRequest } = await import('../localApiRouter.js')
    openProfile(3, [3])
    await otherTabDeletes(3, 4)
    // The tab has moved to 4 since; the request was built for 3.
    openProfile(4, [4])
    await expect(writeProfileIdFromHeaders({ 'X-Profile-Id': '3' })).rejects.toBeInstanceOf(
      ProfileGoneError
    )
    const reply = await routeApiRequest('/api/import-rules', {
      method: 'DELETE',
      headers: { 'X-Profile-Id': '3' },
    })
    expect(reply.status).toBe(403)
    expect(await reply.json()).toEqual({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE })
    // Before the tab has a profile open, a gone id still falls back, as a new tab always did.
    resetTabProfileForTests()
    expect(await writeProfileIdFromHeaders({ 'X-Profile-Id': '3' })).toBe(4)
  })

  it('before it opened one, takes the first profile, as a new tab always did', async () => {
    localStorage.setItem('currentProfileId', '9')
    const adapter = new IndexedDBAdapter()
    expect(await adapter.getCurrentProfileId()).toBe(3)
    expect(activeProfileId()).toBe(3)
  })
})
