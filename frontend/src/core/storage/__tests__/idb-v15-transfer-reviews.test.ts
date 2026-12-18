/**
 * IndexedDB version 15 (mirrors worker migration 0046): the store of transfers to check and
 * decisions on pairs of rows, one record per pair of sources in a profile, and the Type and
 * Category cells every source keeps, empty for the sources made before. Opened through the real
 * upgrade (getDB), from a v14 database as the app shipped it. Every name and amount is invented.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/** A source as version 14 stored it: no Type or Category cell. */
const V14_SOURCE: Row = {
  id: 7,
  profile_id: 1,
  transaction_id: 3,
  side: 'both',
  kind: 'csv',
  source_ref: 'household.csv',
  external_id: null,
  posted_date: '2026-02-01',
  raw_amount: -3.8,
  raw_currency: 'EUR',
  raw_description: 'Bakery',
  raw_account: 'Everyday',
  raw_counterparty: '',
  raw_row: '["2026-02-01","Bakery","-3.80"]',
  raw_fingerprint: 'abc',
  occurrence: 1,
  state: null,
  status: 'active',
  import_id: 'feb',
  row_number: 2,
  created_at: '2026-02-02T10:00:00.000Z',
  updated_at: '2026-02-02T10:00:00.000Z',
}

describe('the v15 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  /** A v14 database as the app shipped it: v13's stores and the source records' own. */
  async function v14With(sources: Row[]): Promise<void> {
    await deleteDB(DB_NAME)
    const v14 = await openDB(DB_NAME, 14, {
      upgrade(upgrading) {
        createV12Schema(upgrading)
        upgrading
          .createObjectStore('retirement_goals', { keyPath: 'id', autoIncrement: true })
          .createIndex('by_profile', 'profile_id')
        const store = upgrading.createObjectStore('transaction_sources', {
          keyPath: 'id',
          autoIncrement: true,
        })
        store.createIndex('by_profile', 'profile_id')
        store.createIndex('by_transaction', 'transaction_id')
      },
    })
    for (const row of sources) await v14.put('transaction_sources', row)
    v14.close()
  }

  /** A fresh module, so getDB() opens the database again and runs the real upgrade. */
  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it('adds the store of transfers to check, one record per pair of sources in a profile', async () => {
    await v14With([])
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    const store = upgraded.transaction('transfer_reviews').objectStore('transfer_reviews')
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
      ['by_first', 'first_transaction_id', false],
      ['by_pair', ['profile_id', 'pair_key'], true],
      ['by_profile', 'profile_id', false],
      ['by_second', 'second_transaction_id', false],
    ])

    // The same pair of sources is one record in a profile, and may be one in another profile.
    await upgraded.add('transfer_reviews', { profile_id: 1, pair_key: '7:9', status: 'open' })
    await upgraded.add('transfer_reviews', { profile_id: 2, pair_key: '7:9', status: 'open' })
    await expect(
      upgraded.add('transfer_reviews', { profile_id: 1, pair_key: '7:9', status: 'kept_apart' })
    ).rejects.toThrow()
  })

  it('gives every source made before an empty Type and Category cell, and changes nothing else', async () => {
    await v14With([V14_SOURCE, { ...V14_SOURCE, id: 8, raw_description: 'Market' }])
    const upgraded = await openWithTodaysCode()
    expect(await upgraded.getAll('transaction_sources')).toEqual([
      { ...V14_SOURCE, raw_type: '', raw_category: '' },
      { ...V14_SOURCE, id: 8, raw_description: 'Market', raw_type: '', raw_category: '' },
    ])

    // Opened again, nothing changes.
    const reopened = await openWithTodaysCode()
    expect(reopened.version).toBe(DB_VERSION)
    expect(await reopened.getAll('transaction_sources')).toHaveLength(2)
  })
})
