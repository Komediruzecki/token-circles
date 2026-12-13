/**
 * A Category type pill the person picks by hand in Map columns counts as their choice, as a role
 * the rule set gives does (owner decision 5, 13 Dec 2026): the Import page sends the names it picked
 * with the dry run and the import, and a pill left as Map columns set it stays a default. Through
 * the real local-first router. Every name and amount here is invented.
 */
import { createRoot } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import type * as ApiFetchModule from '../../../core/apiFetch'
import type { ImportFlow } from '../importFlow'

/** The body of every import request the page sent, dry runs included. */
const sent = vi.hoisted(() => ({ bodies: [] as Array<Record<string, unknown>> }))

vi.mock('../../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<typeof ApiFetchModule>()
  return {
    ...real,
    apiFetch: (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/import/execute') && typeof init?.body === 'string') {
        sent.bodies.push(JSON.parse(init.body) as Record<string, unknown>)
      }
      return real.apiFetch(url, init)
    },
  }
})

let flow: ImportFlow
let dispose: () => void

beforeAll(async () => {
  await Promise.all([import('../importFlow'), import('../../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  sent.bodies = []
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('accounts', {
    name: 'Checking',
    type: 'giro',
    balance: 0,
    starting_balance: 0,
    profile_id: 1,
  })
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

// Map columns reads "Savings" as an account by default; nothing books into or from it.
const CSV = [
  'Date,Description,Amount,Category,Means of Payment,Type',
  '2026-09-14,Put aside,-60,Savings,Checking,Expense',
  '2026-09-15,Bakery,-4,Cafes,Checking,Expense',
].join('\n')

async function upload(csv: string, name: string): Promise<void> {
  flow.handleFileSelect({
    target: { files: [new File([csv], name, { type: 'text/csv' })] },
  } as unknown as Event)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await waitUntil(() => !flow.loading() && flow.currentRows().length > 0, 'the upload')
}

async function stored() {
  const db = await getDB()
  const accounts = (await db.getAll('accounts')) as Array<{ id: number; name: string }>
  const rows = (await db.getAll('transactions')) as Array<{
    description: string
    type: string
    transfer_account_id?: number | null
  }>
  return { accounts, put: rows.find((row) => row.description === 'Put aside') }
}

describe('a Category type picked by hand in Map columns', () => {
  it('goes with the dry run and the import, and makes the account the person picked', async () => {
    await upload(CSV, 'picked.csv')
    expect(flow.categoryTypes()).toMatchObject({ Savings: 'account' })
    flow.handleCategoryTypeToggle('Savings', 'account')

    await flow.goToPreview()
    await flow.handleImport('all')
    await waitUntil(() => !flow.loading(), 'the import')
    expect(flow.error()).toBeNull()

    expect(sent.bodies.length).toBeGreaterThanOrEqual(2)
    for (const body of sent.bodies) expect(body.pickedCategoryTypes).toEqual(['Savings'])
    const { accounts, put } = await stored()
    const savings = accounts.find((a) => a.name === 'Savings')
    expect(savings).toBeDefined()
    expect(put).toMatchObject({ type: 'transfer', transfer_account_id: savings!.id })
  })

  it('stays a default where nobody picked it: the row files under a category of the name', async () => {
    await upload(CSV, 'untouched.csv')
    await flow.goToPreview()
    await flow.handleImport('all')
    await waitUntil(() => !flow.loading(), 'the import')
    expect(flow.error()).toBeNull()

    for (const body of sent.bodies) expect(body.pickedCategoryTypes).toEqual([])
    const { accounts, put } = await stored()
    expect(accounts.map((a) => a.name)).toEqual(['Checking'])
    expect(put).toMatchObject({ type: 'expense' })
  })

  it('is forgotten when another file is typed afresh', async () => {
    await upload(CSV, 'first.csv')
    flow.handleCategoryTypeToggle('Savings', 'account')
    await upload(
      [
        'Date,Description,Amount,Category,Means of Payment',
        '2026-09-20,Lunch,-9,Cafes,Checking',
      ].join('\n'),
      'second.csv'
    )
    flow.goToMapping()
    await flow.goToPreview()
    expect(sent.bodies.at(-1)?.pickedCategoryTypes).toEqual([])
  })
})
