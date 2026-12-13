/**
 * Map columns' Tracking start date goes to every account in the import. It read the category
 * column alone, so an account that appears only as a Means of Payment kept no date, and its
 * starting balance was dated on the import day, after the rows it comes before.
 * Every name and amount here is invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type { ImportFlow } from '../importFlow'

let flow: ImportFlow
let dispose: () => void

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
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

// Main account and Jo's account appear only as a Means of Payment; Savings only as the
// destination of a transfer, in the category column.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-10-01,Pay,2000,Salary,Main account,Income',
  "2026-10-02,Market,30,Groceries,Jo's account,Expense",
  '2026-10-03,To savings,100,Savings,Main account,Transfer',
  '2026-10-04,Into the jar,25,Holiday jar,Main account,Expense',
].join('\n')

async function mapTheSheet(): Promise<void> {
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'ledger.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
  expect(flow.categoryTypes()).toMatchObject({
    Salary: 'income',
    Groceries: 'expense',
    'Holiday jar': 'expense',
    Savings: 'account',
    'Main account': 'account',
    "Jo's account": 'account',
  })
}

describe('the Tracking start date', () => {
  it('goes to every account, the ones only a Means of Payment names included', async () => {
    await mapTheSheet()
    flow.applyUniversalStartDate('2026-09-30')
    expect(flow.accountBalanceDates()).toEqual({
      Savings: '2026-09-30',
      'Main account': '2026-09-30',
      "Jo's account": '2026-09-30',
    })
  })

  it('goes to a name set to Account after it was chosen, unless that name has its own date', async () => {
    await mapTheSheet()
    flow.applyUniversalStartDate('2026-09-30')
    flow.handleCategoryTypeToggle('Holiday jar', 'account')
    expect(flow.accountBalanceDates()['Holiday jar']).toBe('2026-09-30')

    flow.setAccountBalanceDates({ ...flow.accountBalanceDates(), Groceries: '2026-08-31' })
    flow.handleCategoryTypeToggle('Groceries', 'account')
    expect(flow.accountBalanceDates().Groceries).toBe('2026-08-31')
  })
})
