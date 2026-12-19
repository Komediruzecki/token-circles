/**
 * A failed open that is not an upgrade is asked of the browser again (review of #895, finding 4).
 *
 * An open that fails with no upgrade (a browser-side failure: Safari losing its connection to its
 * database server, an UnknownError) kept its rejected dbPromise, so every later request in the tab,
 * Try again on the boot screen included, got the same rejection without asking the browser again,
 * until the page reloaded. Now every failed open resets it.
 *
 * The first open fails once, the way the browser would (a VersionError, the one failure
 * fake-indexeddb gives on demand), and then the browser opens it. Every value here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IDBPDatabase } from 'idb'

vi.mock('@pwa-kit', () => ({ reloadToLatest: vi.fn(async () => {}) }))

async function loadTab() {
  vi.resetModules()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const idb = (await import('../idb.js')) as Record<string, unknown>
  return {
    getDB: idb.getDB as () => Promise<IDBPDatabase>,
    databaseOpen: idb.databaseOpen as () => Promise<IDBPDatabase>,
  }
}

const factory = globalThis.indexedDB as IDBFactory & { open: IDBFactory['open'] }
const realOpen = factory.open.bind(factory)

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  factory.open = realOpen
  vi.restoreAllMocks()
  localStorage.clear()
  vi.resetModules()
})

describe('an open that failed once, with no upgrade', () => {
  it('is asked of the browser again by the next request in the tab, which opens it', async () => {
    // The database exists at this build's version: no upgrade from here on.
    const first = await loadTab()
    ;(await first.getDB()).close()

    const tab = await loadTab()
    let opens = 0
    let failNext = true
    factory.open = ((name: string, version?: number) => {
      opens += 1
      if (failNext) {
        failNext = false
        return realOpen(name, 1)
      }
      return realOpen(name, version)
    }) as IDBFactory['open']

    await expect(tab.databaseOpen()).rejects.toMatchObject({ name: 'StorageBlockedError' })
    // Try again, now that the browser would open it.
    const db = await tab.databaseOpen()
    expect(opens, 'asked of the browser twice').toBe(2)
    db.close()
  }, 60_000)
})
