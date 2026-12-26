import { beforeEach, describe, expect, it } from 'vitest'
import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../../../../shared/householdAccess'
import { createProfileId } from '../handlers/helpers.js'
import { getDB } from '../idb.js'

// The profile a new row goes to (handlers/helpers.ts, createProfileId). Real `idb` on
// fake-indexeddb (see src/test-setup.ts). Every name is invented.

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_had_profiles', '1')
  const db = await getDB()
  await db.clear('profiles')
  await db.add('profiles', { id: 3, name: 'Sample Home', created_at: '2026-01-01' })
  await db.add('profiles', { id: 4, name: 'Sample Cabin', created_at: '2026-01-01' })
  localStorage.setItem('currentProfileId', '3')
})

describe('createProfileId', () => {
  it('takes the profile the request names, active or not', async () => {
    expect(await createProfileId({ 'X-Profile-Id': '4' })).toBe(4)
    expect(await createProfileId({ 'X-Profile-Id': '3' })).toBe(3)
  })

  it('takes the active profile when the request names none', async () => {
    expect(await createProfileId()).toBe(3)
    expect(await createProfileId({ 'X-Profile-Id': ' ' })).toBe(3)
  })

  it('answers null for another profile this browser no longer has, or a malformed id', async () => {
    expect(await createProfileId({ 'X-Profile-Id': '9' })).toBeNull()
    expect(await createProfileId({ 'X-Profile-Id': 'abc' })).toBeNull()
  })

  // The app names the active profile on every request. An active profile deleted in another tab
  // keeps the fallback every create had, so a create is never refused for the app's own header.
  it('keeps the old fallback when the active profile it names is gone', async () => {
    localStorage.setItem('currentProfileId', '7')
    expect(await createProfileId({ 'X-Profile-Id': '7' })).toBe(3)
    expect(localStorage.getItem('currentProfileId')).toBe('3')
  })

  it('refuses a create through the router for a gone profile, and files nothing', async () => {
    const { routeApiRequest } = await import('../localApiRouter.js')
    const db = await getDB()
    await db.clear('tags')
    const reply = await routeApiRequest('/api/tags', {
      method: 'POST',
      headers: { 'X-Profile-Id': '9', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'sample-trip', color: '#336699' }),
    })
    expect(reply.status).toBe(403)
    expect(await reply.json()).toEqual({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE })
    expect(await db.getAll('tags')).toEqual([])
  })
})
