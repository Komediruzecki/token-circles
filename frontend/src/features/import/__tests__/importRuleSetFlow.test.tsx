/**
 * The Import page follows the profile's rule set (shared/bankImport/rulesSpec.ts): Map columns
 * types the names it gives roles and shows the account types it gives, and the preview reads the
 * rows with its handling until the person picks otherwise. Through the real local-first router.
 * Every name and amount here is invented.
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
  for (let i = 0; i < 400; i++) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

async function storeRules(body: unknown): Promise<void> {
  const res = await routeApiRequest('http://localhost/api/import-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    body: JSON.stringify(body),
  })
  expect(res.status).toBe(200)
}

// A move from Checking to Jar recorded from both accounts, money into holdings the profile does not
// have yet, and money back. The keyword guess reads both new names as expense categories; the rule
// set calls one an account and the other income.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-03-01,Card payment JAR,-50,Jar,Checking,Expense',
  '2026-03-02,Top-up from Checking,50,Jar,Checking,Transfer',
  '2026-03-03,Into the holdings,-200,Holdings,Checking,Expense',
  '2026-03-04,Money back,12,Payback,Checking,Income',
].join('\n')

async function upload(): Promise<void> {
  await flow.loadBankAccounts()
  await flow.syncBankRulesFromApi()
  flow.handleFileSelect({
    target: { files: [new File([CSV], 'sheet.csv', { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading(), 'the upload')
}

describe('the Import page with a rule set', () => {
  it('types the names it gives roles and shows the account types it gives', async () => {
    await storeRules({
      version: 1,
      nameRoles: { holdings: 'account', Payback: 'income' },
      accountTypes: { Holdings: 'investment' },
    })
    await upload()
    expect(flow.categoryTypes()).toMatchObject({ Holdings: 'account', Payback: 'income' })
    expect(flow.accountTypeOf('Holdings')).toBe('ib')
    // A type picked in Map columns wins over the rule set's; a name it does not give stays giro.
    flow.setAccountTypes({ Holdings: 'savings' })
    expect(flow.accountTypeOf('Holdings')).toBe('savings')
    expect(flow.accountTypeOf('Jar')).toBe('giro')
  })

  it("previews with the rule set's handling until the person picks the other way", async () => {
    await storeRules({ version: 1, handling: { mirroredMoves: 'keep-both' } })
    await upload()
    await flow.goToPreview()
    await waitUntil(
      () => flow.previewIssues().some((issue) => issue.kind === 'mirrored_move'),
      'the preview to name the pair'
    )
    expect(flow.mirroredMoves()).toBe('keep-both')
    expect(flow.linkedRows()).toEqual([])

    await flow.setMirroredMovesAndPreview('link')
    await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link the pair')
    expect(flow.mirroredMoves()).toBe('link')
  })

  it('previews keep-one in the rule set, the setting before linking, as link', async () => {
    await storeRules({ version: 1, handling: { mirroredMoves: 'keep-one' } })
    await upload()
    await flow.goToPreview()
    await waitUntil(() => flow.linkedRows().length === 1, 'the preview to link the pair')
    expect(flow.mirroredMoves()).toBe('link')
  })
})
