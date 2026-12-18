/**
 * IndexedDB version 20 (mirrors worker migration 0051): every anchor but the opening records the
 * rows its period has now (rows_at_save) and the day that period starts after (rows_from), as
 * local-first counts them, so an import holds rows at a check only while they are all there.
 * Opened through the real upgrade (getDB), from a v19 database as the app shipped it. Invented
 * accounts, dates and amounts only.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/** A v19 database as the app shipped it, holding the rows given. */
async function v19With(rows: { accounts: Row[]; transactions: Row[]; anchors: Row[] }) {
  await deleteDB(DB_NAME)
  const v19 = await openDB(DB_NAME, 19, {
    upgrade(upgrading) {
      createV12Schema(upgrading)
      upgrading
        .createObjectStore('retirement_goals', { keyPath: 'id', autoIncrement: true })
        .createIndex('by_profile', 'profile_id')
      const sources = upgrading.createObjectStore('transaction_sources', {
        keyPath: 'id',
        autoIncrement: true,
      })
      sources.createIndex('by_profile', 'profile_id')
      sources.createIndex('by_transaction', 'transaction_id')
      const reviews = upgrading.createObjectStore('transfer_reviews', {
        keyPath: 'id',
        autoIncrement: true,
      })
      reviews.createIndex('by_profile', 'profile_id')
      reviews.createIndex('by_pair', ['profile_id', 'pair_key'], { unique: true })
      reviews.createIndex('by_first', 'first_transaction_id')
      reviews.createIndex('by_second', 'second_transaction_id')
      const anchors = upgrading.createObjectStore('account_anchors', {
        keyPath: 'id',
        autoIncrement: true,
      })
      anchors.createIndex('by_profile', 'profile_id')
      anchors.createIndex('by_account', 'account_id')
      anchors.createIndex('by_account_day', ['account_id', 'as_of_date'], { unique: true })
      const choices = upgrading.createObjectStore('import_choices', {
        keyPath: 'id',
        autoIncrement: true,
      })
      choices.createIndex('by_profile', 'profile_id')
      choices.createIndex('by_sheet', ['profile_id', 'sheet_id', 'tab'], { unique: true })
      const people = upgrading.createObjectStore('people', { keyPath: 'id', autoIncrement: true })
      people.createIndex('by_profile', 'profile_id')
      people.createIndex('by_name_key', ['profile_id', 'name_key'], { unique: true })
    },
  })
  await v19.put('profiles', { id: 1, name: 'Example' })
  await v19.put('profiles', { id: 2, name: 'Other' })
  for (const account of rows.accounts) await v19.put('accounts', account)
  for (const transaction of rows.transactions) await v19.put('transactions', transaction)
  for (const anchor of rows.anchors) await v19.put('account_anchors', anchor)
  v19.close()
}

const account = (id: number, name: string, profile = 1): Row => ({
  id,
  profile_id: profile,
  name,
  type: 'giro',
  currency: 'EUR',
  balance: 0,
  starting_balance: 0,
  drift_check: 1,
  drift_tolerance: null,
})

let nextRow = 1
const tx = (extra: Row): Row => ({
  id: nextRow++,
  profile_id: 1,
  description: 'Example row',
  type: 'expense',
  amount: 12.5,
  currency: 'EUR',
  account_id: null,
  transfer_account_id: null,
  ...extra,
})

const anchor = (id: number, accountId: number, day: string, source = 'statement'): Row => ({
  id,
  profile_id: 1,
  account_id: accountId,
  as_of_date: day,
  balance: 100,
  currency: 'EUR',
  source,
  holds: null,
  note: '',
  drift_at_save: source === 'migrated' ? null : 0,
  accepted_at: null,
  created_at: '2026-12-01T09:00:00Z',
  updated_at: '2026-12-01T09:00:00Z',
})

describe('the v20 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  it('records the rows each period has now, from the rows of its own profile', async () => {
    await v19With({
      accounts: [account(1, 'Everyday'), account(2, 'Savings'), account(3, 'Wallet')],
      transactions: [
        // History: before the opening, and on its day.
        tx({ account_id: 1, date: '2026-09-15' }),
        tx({ account_id: 1, date: '2026-10-01' }),
        // Everyday's 30 Nov period: an expense, an income, a row on the check's day, and a
        // transfer to Savings that arrives on 1 Dec.
        tx({ account_id: 1, date: '2026-10-20' }),
        tx({ account_id: 1, type: 'income', date: '2026-11-05' }),
        tx({ account_id: 1, date: '2026-11-30' }),
        tx({
          account_id: 1,
          transfer_account_id: 2,
          type: 'transfer',
          date: '2026-11-30',
          transfer_date: '2026-12-01',
        }),
        // Everyday's 31 Dec period: a transfer with no destination moves nothing in local-first,
        // an income with no account arrives in Everyday.
        tx({ account_id: 1, type: 'transfer', date: '2026-12-05' }),
        tx({ transfer_account_id: 1, type: 'income', date: '2026-12-10' }),
        // A row of another profile does not move this profile's account.
        tx({ profile_id: 2, account_id: 1, date: '2026-11-15' }),
      ],
      anchors: [
        anchor(1, 1, '2026-10-01', 'migrated'),
        anchor(2, 1, '2026-11-30'),
        anchor(3, 1, '2026-12-31', 'you'),
        anchor(4, 2, '2026-11-01', 'migrated'),
        anchor(5, 2, '2026-12-15'),
        // A first anchor, with no opening before it: no period, so nothing to record.
        anchor(6, 3, '2026-11-30', 'you'),
      ],
    })

    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    expect(db.version).toBe(DB_VERSION)
    const after = new Map(
      ((await db.getAll('account_anchors')) as Row[]).map((a) => [
        a.id,
        { rows_at_save: a.rows_at_save, rows_from: a.rows_from },
      ])
    )
    expect(Object.fromEntries(after)).toEqual({
      1: { rows_at_save: null, rows_from: null },
      2: { rows_at_save: 4, rows_from: '2026-10-01' },
      3: { rows_at_save: 1, rows_from: '2026-11-30' },
      4: { rows_at_save: null, rows_from: null },
      5: { rows_at_save: 1, rows_from: '2026-11-01' },
      6: { rows_at_save: null, rows_from: null },
    })
    // Everything else about an anchor is as it was.
    expect(await db.get('account_anchors', 2)).toMatchObject({
      as_of_date: '2026-11-30',
      balance: 100,
      source: 'statement',
      drift_at_save: 0,
      accepted_at: null,
    })
  })
})
