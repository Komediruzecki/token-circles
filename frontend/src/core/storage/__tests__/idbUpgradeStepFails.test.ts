/**
 * An upgrade step that fails with a plain error (follow-up to #894, finding 5; older than #894).
 *
 * idb ignores what the upgrade callback returns, and upgradeSchema is async: a plain error after
 * its first await (a TypeError from odd legacy data, or a bug in a step) rejected its promise and
 * aborted nothing. The versionchange transaction then committed what the steps before the error
 * wrote, at DB_VERSION, and the next open ran no upgrade, so the steps after the error never ran.
 * Now the failed step aborts the transaction: the data and its version stay as they were, the open
 * fails as 'unfinished' (with Try again on the boot screen), and the next open runs every step.
 *
 * v14's first line (`new Date().toISOString()`) throws a TypeError once, after v13 has moved a
 * retirement goal. Every value here is invented.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_UPGRADE_FAILED_EVENT } from '../../apiError'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

vi.mock('@pwa-kit', () => ({ reloadToLatest: vi.fn(async () => {}) }))

const DB_NAME = 'finance-manager'

async function loadTab() {
  vi.resetModules()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('finance_had_profiles', '1')
  const idb = (await import('../idb.js')) as Record<string, unknown>
  return {
    getDB: idb.getDB as () => Promise<IDBPDatabase>,
    databaseOpen: idb.databaseOpen as () => Promise<IDBPDatabase>,
  }
}

beforeEach(async () => {
  localStorage.clear()
  await deleteDB(DB_NAME)
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  vi.resetModules()
})

async function v12WithARetirementGoal(): Promise<void> {
  const old = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
  const tx = old.transaction(['profiles', 'transactions', 'goals'], 'readwrite')
  await tx.objectStore('profiles').put({ id: 1, name: 'Sample Household' })
  await tx.objectStore('goals').put({
    id: 1,
    profile_id: 1,
    name: 'Sample retirement',
    target_amount: 100000,
    current_age: 40,
    retirement_age: 65,
  })
  await tx.objectStore('transactions').put({
    id: 1,
    profile_id: 1,
    description: 'Sample shop',
    amount: 12,
    date: '2026-01-15',
    type: 'expense',
    category_id: null,
    currency: 'EUR',
    import_id: 'sample-import',
  })
  await tx.done
  old.close()
}

describe('an upgrade step that fails with a plain error', () => {
  it('leaves the data and its version as they were, and the next open runs every step', async () => {
    await v12WithARetirementGoal()
    // The first toISOString from here on throws: v14's `const now = ...`.
    vi.spyOn(Date.prototype, 'toISOString').mockImplementationOnce(() => {
      throw new TypeError('Sample plain error in an upgrade step')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const heard: unknown[] = []
    const hear = (event: Event) => heard.push((event as CustomEvent<unknown>).detail)
    window.addEventListener(STORAGE_UPGRADE_FAILED_EVENT, hear)
    const first = await loadTab()
    const failed = await first.databaseOpen().then(
      () => null,
      (error: unknown) => error
    )
    window.removeEventListener(STORAGE_UPGRADE_FAILED_EVENT, hear)

    expect((failed as { reason?: unknown } | null)?.reason, 'the open fails').toBe('unfinished')
    expect(heard.map((e) => (e as { reason?: unknown }).reason)).toEqual(['unfinished'])

    // The database as the failed open left it, read with no version asked for.
    const after = await openDB(DB_NAME)
    expect(after.version, 'still at the version it had').toBe(12)
    expect(after.objectStoreNames.contains('retirement_goals'), 'no v13 store').toBe(false)
    expect((await after.getAll('goals')).length, 'the goal v13 moved is back').toBe(1)
    after.close()

    // Opened again with nothing thrown: every step runs.
    const second = await loadTab()
    const again = await second.getDB()
    expect(again.version).toBe(DB_VERSION)
    expect((await again.getAll('retirement_goals')).length).toBe(1)
    expect((await again.getAll('goals')).length).toBe(0)
    expect((await again.getAll('transaction_sources')).length, 'v14 ran').toBe(1)
    again.close()
  }, 60_000)

  it('in the same tab, Try again opens it with every step run', async () => {
    await v12WithARetirementGoal()
    // The first toISOString from here on throws: v14's `const now = ...`.
    vi.spyOn(Date.prototype, 'toISOString').mockImplementationOnce(() => {
      throw new TypeError('Sample plain error in an upgrade step')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tab = await loadTab()
    await expect(tab.databaseOpen()).rejects.toMatchObject({ reason: 'unfinished' })

    const db = await tab.databaseOpen()
    expect(db.version).toBe(DB_VERSION)
    expect((await db.getAll('transaction_sources')).length).toBe(1)
    db.close()
  }, 60_000)

  it('is no update that stopped where the database is made for the first time', async () => {
    vi.spyOn(IDBDatabase.prototype, 'createObjectStore').mockImplementationOnce(() => {
      throw new TypeError('Sample plain error as the database is made')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const heard = vi.fn()
    window.addEventListener(STORAGE_UPGRADE_FAILED_EVENT, heard)
    const tab = await loadTab()
    const failed = await tab.databaseOpen().then(
      () => null,
      (error: unknown) => error
    )
    window.removeEventListener(STORAGE_UPGRADE_FAILED_EVENT, heard)
    expect((failed as { reason?: unknown } | null)?.reason).toBe('stalled')
    expect(heard).not.toHaveBeenCalled()
    ;(await tab.getDB()).close()
  }, 60_000)
})
