/**
 * The Activity feed files each item under the day it happened on the person's calendar. An invite
 * or an import carries an instant (created_at, UTC), and its first ten characters are UTC's date:
 * at 00:30 in Zagreb that is still the day before, so a fresh invite read as yesterday's.
 * Invented names, addresses and dates only.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const hostZone = process.env.TZ
process.env.TZ = 'Europe/Zagreb'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return { ...actual, unlocks: () => [], snapshot: () => null }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, activeIsTotalsOnly: () => false }
})

import { api } from '../../../core/api'
import { getActivityItems, refreshActivityFeeds, resetActivityStore } from '../activityStore'

const respond = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  resetActivityStore()
  vi.spyOn(api, 'getBills').mockResolvedValue([])
  // 22:30 UTC on 7 October: 00:30 on the 8th in Zagreb, on summer time.
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([
    { id: 5, created_at: '2026-10-07T22:30:00.000Z', imported: 12, source: 'Example Bank' },
  ] as never)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(raw, 'http://localhost')
      if (url.pathname === '/api/households/invites/incoming') {
        return respond([
          {
            id: 91,
            household_id: 14,
            household_name: 'Example Lane',
            role: 'member',
            invited_by_label: 'Sam',
            expires_at: '2026-10-15 22:30:00',
            // D1's stamp, UTC: 23:30 on the 7th, 01:30 on the 8th in Zagreb.
            created_at: '2026-10-07 23:30:00',
          },
        ])
      }
      if (url.pathname === '/api/households/joins') return respond([])
      if (url.pathname === '/api/budgets/alerts') return respond({ alerts: [] })
      return respond({ error: 'not stubbed' })
    })
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the Activity feed, on the person’s day', () => {
  it('files an invite and an import under the day they came on in Zagreb', async () => {
    await refreshActivityFeeds()
    const items = getActivityItems('2026-10-08')
    const invite = items.find((item) => item.id === 'household-invite:91')
    const imported = items.find((item) => item.id === 'import:5')

    expect(invite?.dateIso).toBe('2026-10-08')
    expect(imported?.dateIso).toBe('2026-10-08')
  })
})
