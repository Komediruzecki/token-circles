/**
 * An upgrade that is simply slow is waited for, not called stalled (review of #894, B3).
 *
 * databaseOpen() gives up after its deadline and names the reason. With no other tab blocking and
 * nothing released, the reason was 'stalled', whose words tell the person to reload. But the open
 * is not stalled while this tab's own upgrade runs through the rows (v12 to the current version
 * backfills a source for every transaction), and a reload aborts that upgrade, which rolls back
 * and starts again from the beginning on the next load. While it runs there is no deadline, and
 * the boot screen says the data is being updated (STORAGE_UPGRADING_EVENT).
 *
 * The test cuts the deadline to 30 ms so a few thousand invented rows stand in for a phone's
 * slower upgrade of a large local workspace.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

vi.mock('@pwa-kit', () => ({ reloadToLatest: vi.fn(async () => {}) }))

const DB_NAME = 'finance-manager'
const ROWS = 3000

let opened: Array<IDBPDatabase> = []

async function loadTab() {
  vi.resetModules()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('finance_had_profiles', '1')
  const idb = (await import('../idb.js')) as Record<string, unknown>
  ;(idb.__setOpenDeadlineForTest as (ms: number | null) => void)(30)
  const { routeApiRequest } = await import('../localApiRouter')
  const { describeFailure } = await import('../../loadFailure')
  const { STORAGE_WORDS } = await import('../storageTrouble')
  return {
    routeApiRequest,
    describeFailure,
    STORAGE_WORDS,
    getDB: idb.getDB as () => Promise<IDBPDatabase>,
  }
}

beforeEach(async () => {
  localStorage.clear()
  await deleteDB(DB_NAME)
})

afterEach(() => {
  for (const db of opened) db.close()
  opened = []
  localStorage.clear()
  vi.resetModules()
})

describe('this tab upgrading a large local workspace, nobody blocking', () => {
  it('is not told the browser did not open it and to reload (a reload restarts the upgrade)', async () => {
    const old = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
    const tx = old.transaction(['profiles', 'transactions'], 'readwrite')
    await tx.objectStore('profiles').put({ id: 1, name: 'Sample Household' })
    const store = tx.objectStore('transactions')
    for (let i = 1; i <= ROWS; i += 1) {
      void store.put({
        id: i,
        profile_id: 1,
        description: `Sample shop ${i}`,
        amount: 10 + (i % 50),
        date: '2026-01-15',
        type: 'expense',
        category_id: null,
        currency: 'EUR',
        import_id: 'sample-import',
      })
    }
    await tx.done
    old.close()

    const tab = await loadTab()

    let failure: unknown
    try {
      await tab.routeApiRequest('/api/profiles')
    } catch (error) {
      failure = error
    }
    const said = failure === undefined ? '(answered)' : tab.describeFailure(failure).message
    opened.push(await tab.getDB())
    expect(said).not.toBe(tab.STORAGE_WORDS.stalled)
    // It waited for the upgrade, past the 30 ms deadline, and was answered.
    expect(failure).toBeUndefined()
  }, 120_000)
})
