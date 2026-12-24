/**
 * Which profile opens after a restore. A restore gives every profile a new id, so the one that was
 * open is known by its name. The app opened the first one, whoever was looking at which.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb'
import { migrateData } from '../moveData'
import { getStorageAdapter, getStorageMode, resetAdapter, setStorageMode } from '../storageFactory'
import type { ExportData } from '../../../types/storage'

const originalFetch = globalThis.fetch

beforeEach(async () => {
  localStorage.clear()
  resetAdapter()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
})

afterEach(() => {
  globalThis.fetch = originalFetch
  resetAdapter()
})

const file = {
  version: '3.0.0',
  export_date: '2026-03-01T00:00:00.000Z',
  storage_mode: 'self-hosted',
  profiles: ['Home', 'Lake house'].map((name, i) => ({ id: 41 + i, name, created_at: '' })),
  categories: [],
  transactions: [],
  accounts: [],
  budgets: [],
  goals: [],
  loans: [],
  settings: {},
} as unknown as ExportData

const opened = () => ({
  open: Number(localStorage.getItem('currentProfileId')),
  inView: JSON.parse(localStorage.getItem('selectedProfileIds') ?? 'null') as unknown,
})

/** A Worker that restores into profiles 71 and 72, and may be too old to say so. */
function workerAnswering(answer: Record<string, unknown>, others: Record<string, unknown> = {}) {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (path === '/api/import') return Response.json({ first_profile_id: 71, ...answer })
    if (path in others) return Response.json(others[path])
    throw new Error(`Unexpected request: ${path}`)
  }) as typeof fetch
}

describe('after a restore in this browser', () => {
  it.each([
    ['the profile that was open, by its name', 'lake house ', 'Lake house'],
    ['the first one when the file has none of that name', 'Cabin', 'Home'],
    ['the first one when none was open', undefined, 'Home'],
  ])('opens %s', async (_, open, name) => {
    localStorage.setItem('selectedProfileIds', '[1,2]')
    const { profile_ids: ids } = await new IndexedDBAdapter().importData(file, open)
    const stored = (await (await getDB()).getAll('profiles')) as { id: number; name: string }[]
    expect(stored.map((p) => p.id)).toEqual(ids)
    const id = stored.find((p) => p.name === name)!.id
    expect(opened()).toEqual({ open: id, inView: [id] })
  })
})

describe('a restore on the side the app is not on', () => {
  it('opens nothing: the profile that is open stays open', async () => {
    localStorage.setItem('currentProfileId', '42')
    localStorage.setItem('selectedProfileIds', '[42,43]')
    await new IndexedDBAdapter().importData(file, null)
    expect(opened()).toEqual({ open: 42, inView: [42, 43] })

    setStorageMode('self-hosted')
    workerAnswering({ profile_ids: [71, 72] })
    await (await getStorageAdapter()).importData(file, null)
    expect(opened()).toEqual({ open: 42, inView: [42, 43] })
  })
})

describe('after a restore in the cloud', () => {
  beforeEach(() => {
    setStorageMode('self-hosted')
  })

  it.each([
    ['the profile that was open, by its name', 'Lake house', { profile_ids: [71, 72] }, 72],
    ['the first one when the file has none of that name', 'Cabin', { profile_ids: [71, 72] }, 71],
    ['the first one when an older Worker names no other', 'Lake house', {}, 71],
  ])('opens %s', async (_, open, answer, id) => {
    workerAnswering(answer)
    await (await getStorageAdapter()).importData(file, open)
    expect(opened()).toEqual({ open: id, inView: [id] })
  })
})

describe('after moving between this browser and the cloud', () => {
  it('opens the profile that was open, on the way in and on the way out', async () => {
    setStorageMode('self-hosted')
    localStorage.setItem('currentProfileId', '42')
    workerAnswering({ profile_ids: [71, 72] }, { '/api/export': file })
    await expect(migrateData('serverless')).resolves.toMatchObject({ success: true })
    const stored = (await (await getDB()).getAll('profiles')) as { id: number; name: string }[]
    expect(opened().open).toBe(stored.find((p) => p.name === 'Lake house')!.id)

    await expect(migrateData('self-hosted')).resolves.toMatchObject({ success: true })
    expect(getStorageMode()).toBe('self-hosted')
    expect(opened()).toEqual({ open: 72, inView: [72] })
  })
})
