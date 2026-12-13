/**
 * A ledger fed from several accounts' statements records a move between two of them twice: once
 * from each statement, with its own text and a date a day or two apart. The import links such a
 * pair into one transfer that keeps both rows' sources (shared/transferLinks.ts, shared/
 * importPlan.ts step 5); `handling: { mirroredMoves: 'keep-both' }` imports both rows instead, and
 * `keep-one`, the setting before linking, is read as `link`. What IndexedDB stores for a link is
 * read here; shared/contract/scenarios/transferLinks.ts runs the behaviour against both runtimes,
 * and the Worker mirror is worker/test/import-mirrored-moves.test.ts. Every name and amount here
 * is invented.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import { importExecute } from '../localHandlers.js'

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }

// The move from Checking's statement (an Expense into an account, read as a transfer) and from
// Jar's statement (a Transfer), a day apart, then a coffee that pairs with nothing.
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
    'transfer_reviews',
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

async function accountId(name: string): Promise<number> {
  const accounts = (await (await getDB()).getAllFromIndex('accounts', 'by_profile', 1)) as {
    id: number
    name: string
  }[]
  return accounts.find((a) => a.name === name)!.id
}

describe('the same move recorded from both accounts', () => {
  it('links the pair into one transfer that keeps both sources', async () => {
    const preview = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
    })
    const previewBody = (await preview.json()) as Record<string, any>
    expect(previewBody).toMatchObject({ imported: 2, linked: 1, linked_indices: [0], to_check: 0 })
    expect(previewBody.handling.mirroredMoves).toBe('link')
    expect(
      previewBody.issues.find((i: { kind: string }) => i.kind === 'mirrored_move')
    ).toMatchObject({
      group: 'mirrored',
      rows: [0, 1],
      pairs: [{ kept: 1, other: 0, from: 'Checking', to: 'Jar', amount: 50 }],
    })

    const res = await importExecute({ rows: SHEET, mapping: MAPPING, categoryTypes: TYPES })
    expect(res.status).toBe(200)
    expect((await res.json()) as Record<string, any>).toMatchObject({
      imported: 2,
      linked: 1,
      to_check: 0,
    })
    expect(await balances()).toEqual({ Checking: -53, Jar: 50 })

    const db = await getDB()
    const rows = (
      (await db.getAllFromIndex('transactions', 'by_profile', 1)) as Record<string, any>[]
    ).sort((a, b) => a.date.localeCompare(b.date))
    // The Jar row is kept (typed Transfer); the bank's memo beats its generic phrase, and the move
    // is dated by its legs: out of Checking on 1 March, into Jar on 2 March.
    expect(
      rows.map((row) => ({
        description: row.description,
        type: row.type,
        account_id: row.account_id,
        transfer_account_id: row.transfer_account_id ?? null,
        date: row.date,
        transfer_date: row.transfer_date ?? null,
        notes: row.notes ?? '',
      }))
    ).toEqual([
      {
        description: 'Card payment JAR',
        type: 'transfer',
        account_id: await accountId('Checking'),
        transfer_account_id: await accountId('Jar'),
        date: '2026-03-01',
        transfer_date: '2026-03-02',
        notes: '',
      },
      {
        description: 'Coffee',
        type: 'expense',
        account_id: await accountId('Checking'),
        transfer_account_id: null,
        date: '2026-03-03',
        transfer_date: null,
        notes: '',
      },
    ])
    const transfer = rows[0].id as number
    const sources = (
      (await db.getAllFromIndex('transaction_sources', 'by_profile', 1)) as Record<string, any>[]
    ).sort((a, b) => a.id - b.id)
    expect(
      sources.map((source) => ({
        transaction_id: source.transaction_id,
        raw_description: source.raw_description,
        raw_type: source.raw_type,
        status: source.status,
      }))
    ).toEqual([
      {
        transaction_id: transfer,
        raw_description: 'Top-up from Checking',
        raw_type: 'Transfer',
        status: 'active',
      },
      {
        transaction_id: rows[1].id,
        raw_description: 'Coffee',
        raw_type: 'Expense',
        status: 'active',
      },
      {
        transaction_id: transfer,
        raw_description: 'Card payment JAR',
        raw_type: 'Expense',
        status: 'active',
      },
    ])
    // The link is recorded with the kept row as it was, for unlinking.
    const records = (await db.getAll('transfer_reviews')) as Record<string, any>[]
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      profile_id: 1,
      kind: 'pair',
      status: 'linked',
      first_transaction_id: transfer,
      first_source_id: sources[0].id,
      second_source_id: sources[2].id,
      pair_key: `${sources[0].id}:${sources[2].id}`,
    })
    expect(JSON.parse(records[0].detail).restore).toMatchObject({
      type: 'transfer',
      description: 'Top-up from Checking',
      date: '2026-03-02',
    })

    // The same sheet again adds nothing: no row, no link, nothing to check.
    const again = await importExecute({ rows: SHEET, mapping: MAPPING, categoryTypes: TYPES })
    expect((await again.json()) as Record<string, any>).toMatchObject({
      imported: 0,
      duplicates: 3,
      linked: 0,
      to_check: 0,
    })
  })

  it('imports both rows with keep-both, and reads keep-one as link', async () => {
    const both = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
      handling: { mirroredMoves: 'keep-both' },
    })
    const bothBody = (await both.json()) as Record<string, any>
    expect(bothBody).toMatchObject({ imported: 3, linked: 0, to_check: 0 })
    expect(bothBody.issues.find((i: { kind: string }) => i.kind === 'mirrored_move').rows).toEqual([
      0, 1,
    ])

    const res = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      handling: { mirroredMoves: 'keep-one' },
    })
    const body = (await res.json()) as Record<string, any>
    expect(body).toMatchObject({ imported: 2, linked: 1 })
    expect(body.handling.mirroredMoves).toBe('link')
    expect(await balances()).toEqual({ Checking: -53, Jar: 50 })
  })

  it('ignores a handling value it does not know', async () => {
    const res = await importExecute({
      rows: SHEET,
      mapping: MAPPING,
      categoryTypes: TYPES,
      dry_run: true,
      handling: { mirroredMoves: 'drop-all', somethingElse: 'x' },
    })
    expect((await res.json()) as Record<string, any>).toMatchObject({ imported: 2, linked: 1 })
  })
})
