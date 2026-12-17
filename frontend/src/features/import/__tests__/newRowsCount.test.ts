/**
 * The preview's New count is a dry run of exactly the rows the import sends, not the dry run of
 * every row narrowed to the ticked ones. A move recorded from both accounts shows why: with both
 * rows ticked, one row links into the other's transfer and adds nothing; untick the other and the
 * first comes in on its own. Through the real local-first router. Every name and amount here is
 * invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type * as ApiFetchModule from '../../../core/apiFetch'
import type { ImportFlow } from '../importFlow'

/** Set to answer every dry run with a server error, as a failed one is answered. */
const dryRunFails = vi.hoisted(() => ({ on: false }))

vi.mock('../../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<typeof ApiFetchModule>()
  return {
    ...real,
    apiFetch: (url: string, init?: RequestInit) =>
      dryRunFails.on && url === '/api/import/execute?dry_run=1'
        ? Promise.resolve(new Response('{"error":"Example dry run failure"}', { status: 500 }))
        : real.apiFetch(url, init),
  }
})

let flow: ImportFlow
let dispose: () => void

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  dryRunFails.on = false
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const name of ['Checking', 'Jar']) {
    await db.add('accounts', { name, type: 'giro', balance: 0, starting_balance: 0, profile_id: 1 })
  }
  const { createImportFlow } = await import('../importFlow')
  createRoot((done) => {
    dispose = done
    flow = createImportFlow({ initialTab: 'file-upload', autoResetAfterImport: false })
  })
})

afterEach(() => {
  dispose()
})

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 600; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

// The move from Checking's statement (an Expense into Jar) and from Jar's (a Transfer), a day
// apart, then a coffee that pairs with nothing.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-03-01,Card payment JAR,-46.25,Jar,Checking,Expense',
  '2026-03-02,Top-up from Checking,46.25,Jar,Checking,Transfer',
  '2026-03-03,Coffee,-7.75,Cafes,Checking,Expense',
].join('\n')

async function preview(): Promise<void> {
  await flow.loadBankAccounts()
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'sheet.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
  await flow.goToPreview()
}

const counted = () => flow.newRowCount() !== null && !flow.countingNewRows()

describe('the New count', () => {
  it('is what a dry run of the ticked rows inserts', async () => {
    await preview()
    await waitUntil(counted, 'the first count')
    // Both sides ticked: the Expense row links into the Transfer row's transfer.
    expect(flow.linkedRows()).toEqual([0])
    expect(flow.newRowIndices()).toEqual([1, 2])
    expect(flow.filterCounts().new).toBe(2)

    // Untick the Transfer row: the Expense row now comes in on its own. The dry run of every row,
    // narrowed to the ticked rows, would say only the coffee.
    flow.toggleRow(1)
    expect(flow.countingNewRows()).toBe(true)
    await waitUntil(counted, 'the recount')
    expect(flow.newRowIndices()).toEqual([0, 2])
    expect(flow.filterCounts().new).toBe(2)

    await flow.handleImport('selected')
    await waitUntil(() => !flow.loading(), 'the import')
    expect(flow.error()).toBeNull()
    expect(await (await getDB()).count('transactions')).toBe(2)
  })

  it('asks again only when the rows sent change, and keeps the answer for the rows sent', async () => {
    await preview()
    await waitUntil(counted, 'the first count')
    const before = flow.newRowIndices()

    // Untick and tick again before the count asks: the rows sent are the ones counted.
    flow.toggleRow(2)
    flow.toggleRow(2)
    expect(flow.countingNewRows()).toBe(false)
    expect(flow.newRowIndices()).toBe(before)

    // A date range that leaves the coffee out is a new send set.
    flow.setImportEndDate('2026-03-02')
    expect(flow.countingNewRows()).toBe(true)
    await waitUntil(counted, 'the recount')
    expect(flow.newRowIndices()).toEqual([1])
  })

  it('still imports the selected rows, saying so without a number, when a recount fails', async () => {
    await preview()
    await waitUntil(counted, 'the first count')
    expect(flow.importAction()).toEqual({ label: 'Import 2 new rows', disabled: false })

    dryRunFails.on = true
    flow.toggleRow(2)
    await waitUntil(() => !flow.countingNewRows(), 'the failed recount')
    expect(flow.newRowCount()).toBeNull()
    expect(flow.importAction()).toEqual({ label: 'Import selected rows', disabled: false })

    // The count comes back with the next change to the rows sent.
    dryRunFails.on = false
    flow.toggleRow(2)
    await waitUntil(counted, 'the recount')
    expect(flow.importAction()).toEqual({ label: 'Import 2 new rows', disabled: false })
  })
})
