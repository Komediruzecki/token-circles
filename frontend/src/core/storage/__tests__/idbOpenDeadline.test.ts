/**
 * A local-first read that cannot open the database ends in a notice that says why, instead of
 * waiting for good.
 *
 * Opening IndexedDB at a new version waits for every other connection to the old one to close.
 * A tab on an older build, a page kept in the back-forward cache or an installed app left open
 * can hold it for as long as it lives, and the boot screen sat on "Preparing your orbit…" with a
 * toast that went after a minute. Now a request waits a bounded time for the database
 * (databaseOpen in idb.ts) and then fails with StorageBlockedError, whose words say what to do:
 * close the other tabs (this one carries on by itself once they close), or reload when another tab
 * moved the data to a newer version. A database that does not open at all says so too.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

vi.mock('@pwa-kit', () => ({ reloadToLatest: vi.fn(async () => {}) }))

const DB_NAME = 'finance-manager'

/** Every connection a test opened, closed after it so the next one starts from nothing. */
let opened: Array<IDBPDatabase | IDBDatabase> = []

/** A freshly loaded tab: its own connection, its local API router and the failure words. */
async function loadTab() {
  vi.resetModules()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('finance_had_profiles', '1')
  const idb = (await import('../idb.js')) as Record<string, unknown>
  ;(idb.__setOpenDeadlineForTest as ((ms: number | null) => void) | undefined)?.(150)
  const { routeApiRequest } = await import('../localApiRouter')
  const { describeFailure } = await import('../../loadFailure')
  return { routeApiRequest, describeFailure, getDB: idb.getDB as () => Promise<IDBPDatabase> }
}

/** What `promise` did within `ms`: its failure, its answer, or still waiting. */
function within<T>(promise: Promise<T>, ms = 1500): Promise<unknown> {
  return Promise.race([
    promise.then(
      (answer) => ({ answer }),
      (error: unknown) => ({ error })
    ),
    new Promise((resolve) => {
      setTimeout(() => {
        resolve('waiting')
      }, ms)
    }),
  ])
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

describe('an older tab holding the database open', () => {
  it('ends a read in the notice to close it, and the read goes through once it closes', async () => {
    const olderTab = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
    opened.push(olderTab)
    const tab = await loadTab()

    const first = await within(tab.routeApiRequest('/api/profiles'))
    expect(first).not.toBe('waiting')
    const failure = tab.describeFailure((first as { error: unknown }).error)
    expect(failure.kind).toBe('storage')
    expect(failure.message).toBe(
      'Another Token Circles tab or window is holding this update up. Close Token Circles everywhere else on this device, the installed app too, and this one carries on by itself.'
    )

    const reopened = new Promise<void>((resolve) => {
      window.addEventListener(
        'tc:storage-opened',
        () => {
          resolve()
        },
        { once: true }
      )
    })
    olderTab.close()
    expect(await within(reopened)).not.toBe('waiting')

    const next = (await within(tab.routeApiRequest('/api/profiles'))) as { answer?: Response }
    expect(next.answer?.status).toBe(200)
    opened.push(await tab.getDB())
  })
})

describe('this tab having given the database to a newer one', () => {
  it('ends a read in the notice to reload', async () => {
    const tab = await loadTab()
    opened.push(await tab.getDB())
    const newer = await openDB(DB_NAME, DB_VERSION + 1)
    opened.push(newer)

    const result = await within(tab.routeApiRequest('/api/profiles'))
    expect(result).not.toBe('waiting')
    const failure = tab.describeFailure((result as { error: unknown }).error)
    expect(failure.kind).toBe('storage')
    expect(failure.message).toBe(
      'A newer Token Circles updated the data on this device. Reload to keep working.'
    )
  })
})

describe('a database a newer build has already moved on', () => {
  it('says to reload rather than failing without a word', async () => {
    const newer = await openDB(DB_NAME, DB_VERSION + 1)
    newer.close()
    const tab = await loadTab()

    const result = await within(tab.routeApiRequest('/api/profiles'))
    expect(result).not.toBe('waiting')
    const failure = tab.describeFailure((result as { error: unknown }).error)
    expect(failure.kind).toBe('storage')
    expect(failure.message).toBe(
      'A newer Token Circles updated the data on this device. Reload to keep working.'
    )
  })
})
