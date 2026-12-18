/**
 * IndexedDB version 16 (mirrors worker migration 0047): the record a deleted imported row leaves
 * keeps only what matching and the list of deleted rows read. The upgrade clears the rest on the
 * records rows deleted before it left, and leaves every other record as it was. Opened through the
 * real upgrade (getDB), from a v15 database as the app shipped it. Every name and amount is
 * invented.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/** A source as version 15 stored it, for a row still in the app. */
const ACTIVE: Row = {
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
  raw_counterparty: 'Corner Bakery',
  raw_type: 'Expense',
  raw_category: 'Food',
  raw_row: '["2026-02-01","Bakery","-3.80","Everyday"]',
  raw_fingerprint: 'r1:00000000000a0000000000000b',
  occurrence: 1,
  state: null,
  status: 'active',
  import_id: 'feb',
  row_number: 2,
  created_at: '2026-02-02T10:00:00.000Z',
  updated_at: '2026-02-02T10:00:00.000Z',
}

/** The record a row deleted under version 15 left: the whole row. */
const DELETED: Row = {
  ...ACTIVE,
  id: 8,
  transaction_id: null,
  raw_description: 'Bus ticket',
  raw_counterparty: 'City Transit',
  raw_type: 'Expense',
  raw_category: 'Travel',
  raw_row: '["2026-02-02","Bus ticket","-2.10","Everyday"]',
  status: 'deleted',
  external_id: 'tx-77',
  state: 'pending',
  updated_at: '2026-02-05T09:30:00.000Z',
}

describe('the v16 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  /** A v15 database as the app shipped it: v14's stores and the transfers to check. */
  async function v15With(sources: Row[]): Promise<void> {
    await deleteDB(DB_NAME)
    const v15 = await openDB(DB_NAME, 15, {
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
        const reviews = upgrading.createObjectStore('transfer_reviews', {
          keyPath: 'id',
          autoIncrement: true,
        })
        reviews.createIndex('by_profile', 'profile_id')
        reviews.createIndex('by_pair', ['profile_id', 'pair_key'], { unique: true })
        reviews.createIndex('by_first', 'first_transaction_id')
        reviews.createIndex('by_second', 'second_transaction_id')
      },
    })
    for (const row of sources) await v15.put('transaction_sources', row)
    v15.close()
  }

  /** A fresh module, so getDB() opens the database again and runs the real upgrade. */
  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it("clears what a deleted row's record no longer keeps, and nothing else", async () => {
    await v15With([ACTIVE, DELETED])
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    expect(await upgraded.getAll('transaction_sources')).toEqual([
      ACTIVE,
      // What matching and the list read stays, the day it was deleted included.
      {
        ...DELETED,
        raw_row: null,
        raw_type: '',
        raw_category: '',
        raw_counterparty: '',
      },
    ])

    // Opened again, nothing changes.
    const reopened = await openWithTodaysCode()
    expect(reopened.version).toBe(DB_VERSION)
    expect(await reopened.get('transaction_sources', 8)).toMatchObject({
      raw_row: null,
      raw_description: 'Bus ticket',
      external_id: 'tx-77',
      updated_at: '2026-02-05T09:30:00.000Z',
    })
  })
})
