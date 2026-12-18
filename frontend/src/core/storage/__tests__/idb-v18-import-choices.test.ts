/**
 * IndexedDB version 18 (mirrors worker migration 0049): the store of the choices each sheet tab's
 * import made, one per profile per sheet tab. Opened through the real upgrade (getDB), from a v17
 * database as the app shipped it. Every name, link and amount is invented.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

const SOURCE: Row = {
  id: 4,
  profile_id: 1,
  kind: 'google_sheet',
  label: 'Example ledger',
  config: { url: 'https://docs.google.com/spreadsheets/d/example-v18-sheet/edit#gid=0' },
  mapping: { date: 'Date', amount: 'Amount' },
  category_types: { Groceries: 'expense' },
  default_account_id: null,
  schedule: 'manual',
  last_synced_at: null,
  last_cursor: null,
  created_at: '2026-03-01T09:00:00.000Z',
  updated_at: '2026-03-01T09:00:00.000Z',
}

/** A v17 database as the app shipped it, holding one saved sheet. */
async function v17WithASource(): Promise<void> {
  await deleteDB(DB_NAME)
  const v17 = await openDB(DB_NAME, 17, {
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
    },
  })
  await v17.put('profiles', { id: 1, name: 'Example' })
  await v17.put('import_sources', SOURCE)
  v17.close()
}

describe('the v18 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  /** A fresh module, so getDB() opens the database again and runs the real upgrade. */
  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it('adds the store of import choices, one per profile per sheet tab, and leaves the saved sheet as it was', async () => {
    await v17WithASource()
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    const store = upgraded.transaction('import_choices').objectStore('import_choices')
    expect(store.keyPath).toBe('id')
    expect(store.autoIncrement).toBe(true)
    expect(
      Array.from(store.indexNames)
        .sort()
        .map((name) => {
          const index = store.index(name)
          return [name, index.keyPath, index.unique]
        })
    ).toEqual([
      ['by_profile', 'profile_id', false],
      ['by_sheet', ['profile_id', 'sheet_id', 'tab'], true],
    ])
    expect(await upgraded.getAll('import_choices')).toEqual([])
    expect(await upgraded.getAll('import_sources')).toEqual([SOURCE])

    // A tab is one record in a profile; another tab, or another profile, is another record.
    const choice = (profile_id: number, tab: string) => ({
      profile_id,
      sheet_id: 'example-v18-sheet',
      tab,
      picked_types: ['Savings'],
    })
    await upgraded.add('import_choices', choice(1, '0'))
    await upgraded.add('import_choices', choice(1, '1234'))
    await upgraded.add('import_choices', choice(2, '0'))
    await expect(upgraded.add('import_choices', choice(1, '0'))).rejects.toThrow()

    // Opened again, nothing changes.
    const reopened = await openWithTodaysCode()
    expect(reopened.version).toBe(DB_VERSION)
    expect(await reopened.getAll('import_choices')).toHaveLength(3)
  })
})
