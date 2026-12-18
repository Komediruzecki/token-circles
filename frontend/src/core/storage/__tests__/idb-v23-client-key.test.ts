/**
 * The v23 upgrade (idb.ts, mirrors worker migration 0059): the transactions store gains the
 * quick entry's key index, `by_client_key` on [profile_id, client_key], unique, so a profile keeps
 * one transaction per key. Rows stored before, all without a key, stay as they were and stay out
 * of the index, as do new rows without one. Opened through the real upgrade (getDB), from a v20
 * database as the v21 test builds it, so the v21 block runs on the way as well.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

async function v20With(rows: { bills: Row[]; transactions: Row[] }) {
  await deleteDB(DB_NAME)
  const v20 = await openDB(DB_NAME, 20, {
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
  await v20.put('profiles', { id: 1, name: 'Example' })
  for (const bill of rows.bills) await v20.put('bills', bill)
  for (const transaction of rows.transactions) await v20.put('transactions', transaction)
  v20.close()
}

const row = (id: number, extra: Row = {}): Row => ({
  id,
  profile_id: 1,
  description: `Row ${id}`,
  type: 'expense',
  amount: 10,
  date: '2026-12-01',
  ...extra,
})

describe('the v23 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it('adds the unique key index and keeps the rows stored before', async () => {
    await v20With({ bills: [], transactions: [row(1), row(2)] })
    const upgraded = await openWithTodaysCode()

    expect(upgraded.version).toBe(DB_VERSION)
    const index = upgraded
      .transaction('transactions')
      .objectStore('transactions')
      .index('by_client_key')
    expect(index.keyPath).toEqual(['profile_id', 'client_key'])
    expect(index.unique).toBe(true)
    expect(await upgraded.count('transactions')).toBe(2)
    expect(await upgraded.countFromIndex('transactions', 'by_client_key')).toBe(0)
  })

  it('holds one row per key in a profile, any number without one', async () => {
    await v20With({ bills: [], transactions: [] })
    const upgraded = await openWithTodaysCode()

    await upgraded.add('transactions', row(10))
    await upgraded.add('transactions', row(11))
    await upgraded.add('transactions', row(12, { client_key: 'k-12345678' }))
    await upgraded.add('transactions', row(13, { profile_id: 2, client_key: 'k-12345678' }))
    await expect(
      upgraded.add('transactions', row(14, { client_key: 'k-12345678' }))
    ).rejects.toThrow()

    expect(await upgraded.count('transactions')).toBe(4)
    expect(await upgraded.countFromIndex('transactions', 'by_client_key')).toBe(2)
  })
})
