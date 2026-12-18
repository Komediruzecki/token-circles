/**
 * IndexedDB version 21 (mirrors worker migration 0054): the stores of bill payments and "Not this
 * one" decisions, and each bill's payments made into rows from what the bill recorded before
 * (shared/billPayments.ts legacyPaymentRows). Opened through the real upgrade (getDB), from a v20
 * database as the app shipped it. Invented names, dates and amounts only.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { legacyPaymentRows } from '../../../../../shared/billPayments'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'
import type { LegacyPaidBill, LegacyTransaction } from '../../../../../shared/billPayments'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/** A v20 database as the app shipped it, holding the bills and transactions given. */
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

const bill = (id: number, name: string, amount: number, extra: Row): Row => ({
  id,
  profile_id: 1,
  name,
  amount,
  frequency: 'monthly',
  due_date: '2026-01-03',
  account_id: null,
  is_active: 1,
  ...extra,
})

const expense = (id: number, description: string, amount: number, date: string): Row => ({
  id,
  profile_id: 1,
  description,
  amount,
  type: 'expense',
  account_id: null,
  date,
  currency: 'EUR',
  amount_local: amount,
})

/** A bill paid through migration 0053's fields, with the payment its undo put back. */
const WATER = bill(1, 'Example Water', 40, {
  last_paid_date: '2026-11-03',
  last_paid: '2026-11-03',
  payment_transaction_id: 10,
  payment_wrote_transaction: 1,
  payment_previous_paid_date: '2026-10-03',
})
/** A bill paid before those fields, with the expense Mark paid wrote for it. */
const GYM = bill(2, 'Example Gym', 25, { last_paid_date: '2026-11-15', due_date: '2026-01-15' })
/** A bill an older version stamped with last_paid only, and no expense to find. */
const PARKING = bill(3, 'Example Parking', 12.5, {
  last_paid: '2026-11-20',
  due_date: '2026-01-20',
})
/** A bill never paid. */
const PHONE = bill(4, 'Example Phone', 18, { last_paid_date: null })

const TRANSACTIONS = [
  expense(10, 'Example Water', 40, '2026-11-03'),
  expense(11, 'Example Water', 40, '2026-10-03'),
  expense(12, 'Example Gym', 25, '2026-11-15'),
  // Not the parking's: another amount.
  expense(13, 'Example Parking', 15, '2026-11-20'),
]

describe('the v21 upgrade', () => {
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

  it('adds the stores of payments and decisions with their unique keys', async () => {
    await v20With({ bills: [], transactions: [] })
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    const indexes = (name: string) => {
      const store = upgraded.transaction(name).objectStore(name)
      expect(store.keyPath).toBe('id')
      expect(store.autoIncrement).toBe(true)
      return Array.from(store.indexNames)
        .sort()
        .map((index) => [index, store.index(index).keyPath, store.index(index).unique])
    }
    expect(indexes('bill_payments')).toEqual([
      ['by_bill', 'bill_id', false],
      ['by_bill_occurrence', ['bill_id', 'occurrence'], true],
      ['by_profile', 'profile_id', false],
      ['by_transaction', 'transaction_id', true],
    ])
    expect(indexes('bill_match_decisions')).toEqual([
      ['by_bill', 'bill_id', false],
      ['by_pair', ['bill_id', 'transaction_id'], true],
      ['by_profile', 'profile_id', false],
      ['by_transaction', 'transaction_id', false],
    ])

    // Two payments paid outside the app name no transaction, and do not clash on it.
    const payment = (bill_id: number, occurrence: string, transaction_id: number | null) => ({
      profile_id: 1,
      bill_id,
      occurrence,
      transaction_id,
      kind: transaction_id === null ? 'outside' : 'confirmed',
      amount: 10,
      paid_date: occurrence,
    })
    await upgraded.add('bill_payments', payment(1, '2026-11-03', null))
    await upgraded.add('bill_payments', payment(2, '2026-11-03', null))
    await upgraded.add('bill_payments', payment(1, '2026-12-03', 7))
    await expect(upgraded.add('bill_payments', payment(1, '2026-11-03', 8))).rejects.toThrow()
    await expect(upgraded.add('bill_payments', payment(2, '2026-12-03', 7))).rejects.toThrow()
  })

  it("makes each bill's payments into rows by the Worker's rule, and clears the payment fields", async () => {
    await v20With({ bills: [WATER, GYM, PARKING, PHONE], transactions: TRANSACTIONS })
    const upgraded = await openWithTodaysCode()

    const rows = ((await upgraded.getAll('bill_payments')) as Row[]).map(
      ({ id: _id, created_at, ...row }) => {
        // Made on the day it was paid, as Mark paid made it: missed payments read a row made
        // today as a miss answered late (shared/billMissed.ts).
        expect(created_at).toBe(row.paid_date)
        return row
      }
    )
    expect(rows).toEqual([
      // The latest payment, with the expense 0053 named, which Mark paid wrote.
      {
        profile_id: 1,
        bill_id: 1,
        occurrence: '2026-11-03',
        transaction_id: 10,
        kind: 'recorded',
        amount: 40,
        paid_date: '2026-11-03',
      },
      // Mark paid's expense, found by its name, day and amount.
      {
        profile_id: 1,
        bill_id: 2,
        occurrence: '2026-11-15',
        transaction_id: 12,
        kind: 'recorded',
        amount: 25,
        paid_date: '2026-11-15',
      },
      // Paid with no expense to find: outside the app, for the bill's amount.
      {
        profile_id: 1,
        bill_id: 3,
        occurrence: '2026-11-20',
        transaction_id: null,
        kind: 'outside',
        amount: 12.5,
        paid_date: '2026-11-20',
      },
      // The payment before the water's latest, which an undo put back, with its own expense.
      {
        profile_id: 1,
        bill_id: 1,
        occurrence: '2026-10-03',
        transaction_id: 11,
        kind: 'recorded',
        amount: 40,
        paid_date: '2026-10-03',
      },
    ])
    // The shared rule, which migration 0054 mirrors in SQL, gives the same rows.
    expect(rows).toEqual(
      legacyPaymentRows(
        [
          WATER,
          GYM,
          { ...PARKING, last_paid_date: PARKING.last_paid },
          PHONE,
        ] as unknown as LegacyPaidBill[],
        TRANSACTIONS as unknown as LegacyTransaction[]
      )
    )

    // The payment fields are cleared on every bill; the paid dates stay as they were.
    const cleared = {
      payment_transaction_id: null,
      payment_wrote_transaction: null,
      payment_previous_paid_date: null,
    }
    expect(await upgraded.getAll('bills')).toEqual([
      { ...WATER, ...cleared },
      { ...GYM, ...cleared },
      { ...PARKING, ...cleared },
      { ...PHONE, ...cleared },
    ])
    expect(await upgraded.getAll('transactions')).toEqual(TRANSACTIONS)

    // Opened again, nothing changes.
    const reopened = await openWithTodaysCode()
    expect(reopened.version).toBe(DB_VERSION)
    expect(await reopened.getAll('bill_payments')).toHaveLength(4)
  })
})
