/**
 * Picking the Category column again in Map columns keeps the types already given. It rebuilt them
 * from the keyword guess alone: the Means of Payment accounts dropped out of the types (the table
 * still listed them, as Expense), and so did every role the person, the profile and the rule set
 * had given. Through the real local-first router. Every name and amount here is invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { routeApiRequest } from '../../../core/storage/localApiRouter'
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
  // The profile's own: an account, and two names it has only as income categories.
  await db.add('accounts', {
    name: 'Kitty',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    profile_id: 1,
  })
  for (const name of ['Gifts', 'Allowance']) {
    await db.add('categories', { name, type: 'income', color: '#22aa66', profile_id: 1 })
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
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

const CATEGORY = 3
const TAG = 6

// Main account and Jo's account appear only as a Means of Payment. Tag is a second column a
// person could pick as the Category by mistake.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type,Tag',
  '2026-10-01,Pay,2000,Salary,Main account,Income,Work',
  "2026-10-02,Market,30,Groceries,Jo's account,Expense,Food",
  '2026-10-03,Present for Kai,25,Gifts,Main account,Expense,Gifts',
  '2026-10-04,Into the kitty,40,Kitty,Main account,Expense,Holdings',
  '2026-10-05,Money back,12,Payback,Main account,Income,Allowance',
  '2026-10-06,Into the jar,15,Holiday jar,Main account,Expense,Trip',
].join('\n')

async function mapTheSheet(): Promise<void> {
  const res = await routeApiRequest('http://localhost/api/import-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    body: JSON.stringify({ version: 1, nameRoles: { Payback: 'income', Holdings: 'account' } }),
  })
  expect(res.status).toBe(200)
  await flow.loadBankAccounts()
  await flow.loadBankCategories()
  await flow.syncBankRulesFromApi()
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'ledger.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
  expect(flow.columnMapping().category).toBe(CATEGORY)
}

/** The types the Category types table shows: one for each name it lists. */
const shown = () =>
  Object.fromEntries(flow.mappingValues().map((name) => [name, flow.categoryTypes()[name]]))

describe('picking the Category column again', () => {
  it('keeps the type of every name, whoever gave it', async () => {
    await mapTheSheet()
    expect(shown()).toEqual({
      Salary: 'income',
      Groceries: 'expense',
      // The profile has Gifts only as an income category, and Kitty as an account.
      Gifts: 'income',
      Kitty: 'account',
      // The rule set's role.
      Payback: 'income',
      'Holiday jar': 'expense',
      'Main account': 'account',
      "Jo's account": 'account',
    })
    flow.handleCategoryTypeToggle('Holiday jar', 'account')
    const before = shown()

    // The column picker changes only on another column: picking the same one again means picking
    // another first.
    flow.handleColumnMappingChange('category', TAG)
    flow.handleColumnMappingChange('category', CATEGORY)

    expect(shown()).toEqual(before)
    expect(before['Holiday jar']).toBe('account')
  })

  it("starts another file from its own types, not the last file's", async () => {
    await mapTheSheet()
    flow.handleCategoryTypeToggle('Groceries', 'income')
    // Map columns finds no category column in this file by its headers.
    const other = [
      'Date,Description,Amount,Group,Means of Payment',
      '2026-11-02,Market,30,Groceries,Main account',
    ].join('\n')
    flow.handleFileSelect({
      target: { files: [new File([other], 'other.csv', { type: 'text/csv' })] },
    } as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await waitUntil(() => !flow.loading() && flow.currentHeaders()[3] === 'Group', 'the upload')
    expect(flow.columnMapping().category).toBeUndefined()

    flow.handleColumnMappingChange('category', 3)
    expect(shown()).toEqual({ Groceries: 'expense', 'Main account': 'account' })
  })

  it('types a name new to the column as a fresh import does, the rule set and profile first', async () => {
    await mapTheSheet()
    flow.handleColumnMappingChange('category', TAG)
    expect(shown()).toEqual({
      Work: 'expense',
      Food: 'expense',
      Gifts: 'income',
      // A role from the rule set, and a name the profile has only as an income category.
      Holdings: 'account',
      Allowance: 'income',
      Trip: 'expense',
      'Main account': 'account',
      "Jo's account": 'account',
    })
  })
})
