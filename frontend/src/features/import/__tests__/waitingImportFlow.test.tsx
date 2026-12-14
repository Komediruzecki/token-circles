/**
 * An import with rows dated inside a checked period, through the Import page's flow and the real
 * local-first router (L4a): the result line counts the rows that wait at the check, and the card
 * gets them; the same file again finds them waiting, not imported before. Invented values only.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type { ImportFlow, ImportSummary } from '../importFlow'

let flow: ImportFlow
let dispose: () => void
let summaries: ImportSummary[] = []

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  const account = (await db.add('accounts', {
    name: 'Everyday',
    type: 'giro',
    balance: 1000,
    starting_balance: 1000,
    starting_date: '2026-10-01',
    currency: 'EUR',
    drift_check: 1,
    drift_tolerance: null,
    profile_id: 1,
  })) as number
  for (const [as_of_date, source, drift_at_save] of [
    ['2026-10-01', 'migrated', null],
    ['2026-11-30', 'you', 0],
  ] as const) {
    await db.add('account_anchors', {
      account_id: account,
      profile_id: 1,
      as_of_date,
      balance: 1000,
      currency: 'EUR',
      source,
      holds: null,
      note: '',
      drift_at_save,
      accepted_at: null,
      created_at: '2026-12-01T08:00:00.000Z',
      updated_at: '2026-12-01T08:00:00.000Z',
    })
  }
  summaries = []
  const { createImportFlow } = await import('../importFlow')
  createRoot((done) => {
    dispose = done
    flow = createImportFlow({
      initialTab: 'file-upload',
      autoResetAfterImport: false,
      onImported: (summary) => summaries.push(summary),
    })
  })
})

afterEach(() => {
  dispose()
})

async function waitUntil(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

// Two rows inside the 30 Nov check of Everyday, and one after it.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-11-10,Market,-10.25,Food,Everyday,Expense',
  '2026-11-12,Bakery,-2.50,Food,Everyday,Expense',
  '2026-12-03,Cafe,-4.75,Food,Everyday,Expense',
].join('\n')

async function importCsv(): Promise<ImportSummary> {
  await flow.loadBankAccounts()
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'statement.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
  await flow.goToPreview()
  const before = summaries.length
  await flow.handleImport('all')
  await waitUntil(() => !flow.loading(), 'the import')
  expect(flow.error()).toBeNull()
  expect(summaries).toHaveLength(before + 1)
  return summaries[before]
}

describe('an import with rows inside a checked period', () => {
  it('counts the rows that wait, hands them to the card, and finds them waiting next time', async () => {
    const first = await importCsv()
    expect(first.text).toBe('Imported 1 transaction (2 waiting at a balance check)')
    expect(first.waiting?.total).toBe(2)
    expect(first.waiting?.checks.map((check) => check.message)).toEqual([
      '2 rows wait at your 30 Nov 2026 check on Everyday.',
    ])
    expect(first.waiting?.items.map((item) => item.description)).toEqual(['Market', 'Bakery'])
    const db = await getDB()
    expect(await db.count('transactions')).toBe(1)

    flow.resetForm()
    const again = await importCsv()
    expect(again.text).toBe(
      'Imported 0 transactions (1 already imported, skipped, 2 already waiting at a balance check)'
    )
    expect(again.waiting ?? null).toBeNull()
    expect(await db.count('transactions')).toBe(1)
  })
})
