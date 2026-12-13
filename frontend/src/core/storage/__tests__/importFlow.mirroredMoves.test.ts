/**
 * A ledger fed from several accounts' statements records a move between two of them twice: once
 * from each statement, with its own text and a date a day or two apart. The import names such
 * pairs and imports both rows; `handling: { mirroredMoves: 'keep-one' }` keeps one row of each
 * (shared/importPlan.ts). The Worker mirror is worker/test/import-mirrored-moves.test.ts. Every
 * name and amount here is invented.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import { importExecute } from '../localHandlers.js'

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }

const SHEET: string[][] = [
  ['2026-03-01', 'Card payment JAR', '-50.00', 'Jar', 'Checking', 'Expense'],
  ['2026-03-02', 'Top-up from Checking', '50.00', 'Jar', 'Checking', 'Transfer'],
  ['2026-03-03', 'Coffee', '-3.00', 'Cafes', 'Checking', 'Expense'],
]
const TYPES = { Jar: 'account', Checking: 'account', Cafes: 'expense' }

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'transactions',
    'transaction_sources',
    'categories',
    'accounts',
    'settings',
  ]) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
})

async function balances(): Promise<Record<string, number>> {
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', 1)) as {
    name: string
    balance: number
  }[]
  return Object.fromEntries(accounts.map((a) => [a.name, a.balance]))
}

describe('the same move recorded from both accounts', () => {
  it('names the pair and imports both rows by default', async () => {
    const preview = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
    })
    const body = (await preview.json()) as Record<string, any>
    expect(body.imported).toBe(3)
    expect(body.mirrors_left_out).toEqual([])
    expect(body.issues.find((i: { kind: string }) => i.kind === 'mirrored_move')).toMatchObject({
      group: 'mirrored',
      pairs: [{ kept: 1, other: 0, from: 'Checking', to: 'Jar', amount: 50 }],
    })
    const res = await importExecute({ rows: SHEET, mapping: MAPPING, categoryTypes: TYPES })
    expect(((await res.json()) as Record<string, any>).imported).toBe(3)
    expect(await balances()).toEqual({ Checking: -103, Jar: 100 })
  })

  it('keeps one row of each pair when the request says so', async () => {
    const handling = { mirroredMoves: 'keep-one' }
    const preview = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
      handling,
    })
    expect(((await preview.json()) as Record<string, any>).mirrors_left_out).toEqual([0])
    const res = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      handling,
    })
    const body = (await res.json()) as Record<string, any>
    expect(body.imported).toBe(2)
    expect(body.mirrors_left_out).toEqual([0])
    expect(await balances()).toEqual({ Checking: -53, Jar: 50 })

    const again = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      handling,
    })
    const againBody = (await again.json()) as Record<string, any>
    expect(againBody.imported).toBe(0)
    expect(againBody.mirrors_left_out).toEqual([0])
  })
})
