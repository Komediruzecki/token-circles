/**
 * A refund row often carries the category it refunds in Means of Payment and the account in
 * Category. The types Map columns and Sync give a sheet typed every Means of Payment value as an
 * account, so an import created an account for each category that had a refund and booked the
 * refund into it. A category stays a category now (shared/importCategoryTypes.ts). The Worker
 * mirror is worker/test/import-refund-typing.test.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { freshImportTypes, syncTypes } from '../../../../../shared/importCategoryTypes'
import { getDB } from '../idb.js'
import { importExecute } from '../localHandlers.js'

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }

const SHEET: string[][] = [
  ['2026-03-01', 'Shoes', '40.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-02', 'Shirt', '25.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-05', 'Shoes returned', '40.00', 'Main Card', 'Clothes', 'Income'],
  ['2026-03-06', 'To the jar', '100.00', 'Coin Jar', 'Main Card', 'Transfer'],
]

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'categories', 'accounts', 'settings']) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
})

async function accountNames(): Promise<string[]> {
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', 1)) as {
    name: string
  }[]
  return accounts.map((a) => a.name).sort()
}

describe('a sheet with a refund written the other way round', () => {
  it('creates no account for the category in its Means of Payment, imported fresh', async () => {
    const res = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: freshImportTypes(SHEET, MAPPING),
    })
    expect(res.status).toBe(200)
    expect(await accountNames()).toEqual(['Coin Jar', 'Main Card'])
  })

  it('creates no account for it on a Sync either', async () => {
    const res = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: syncTypes(SHEET, MAPPING, { 'Main Card': 'account' }) ?? {},
    })
    expect(res.status).toBe(200)
    expect(await accountNames()).toEqual(['Coin Jar', 'Main Card'])
  })
})
