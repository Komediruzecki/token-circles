/**
 * IndexedDB version 17 (mirrors worker migration 0048): each account gets its drift settings and
 * one migrated anchor, on its starting date or the day before its first row when that is earlier,
 * worth its stored balance less every row, so no balance anyone sees changes. Opened through the
 * real upgrade (getDB), from a v16 database as the app shipped it. Invented accounts, dates and
 * amounts only.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { anchorsByAccount } from '../../../../../shared/balanceAnchors'
import { localComputedBalance } from '../anchorStore'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/** A v16 database as the app shipped it, holding the rows given. */
async function v16With(rows: { accounts: Row[]; transactions: Row[] }): Promise<void> {
  await deleteDB(DB_NAME)
  const v16 = await openDB(DB_NAME, 16, {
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
    },
  })
  await v16.put('profiles', { id: 1, name: 'Example' })
  for (const account of rows.accounts) await v16.put('accounts', account)
  for (const transaction of rows.transactions) await v16.put('transactions', transaction)
  v16.close()
}

const account = (id: number, name: string, extra: Row): Row => ({
  id,
  profile_id: 1,
  name,
  type: 'giro',
  currency: 'EUR',
  notes: '',
  ...extra,
})

let nextRow = 1
const tx = (extra: Row): Row => ({
  id: nextRow++,
  profile_id: 1,
  description: 'Example row',
  type: 'expense',
  currency: 'EUR',
  account_id: null,
  transfer_account_id: null,
  ...extra,
})

describe('the v17 upgrade', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  async function openWithTodaysCode() {
    db?.close()
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return { db, adapter: new fresh.IndexedDBAdapter() }
  }

  it('writes one migrated anchor per account with a day for it, and changes no balance', async () => {
    nextRow = 1
    const accounts = [
      // A running total 3.00 away from its own rows (1,000.00 - 25.00 + 300.00 - 100.00 = 1,175.00).
      account(1, 'Everyday', {
        balance: 1178,
        starting_balance: 1000,
        starting_date: '2026-10-01',
      }),
      account(2, 'Savings', {
        type: 'savings',
        balance: 600,
        starting_balance: 500,
        starting_date: null,
      }),
      account(3, 'Wallet', {
        type: 'cash',
        balance: 160,
        starting_balance: 200,
        starting_date: '2026-12-01',
      }),
      account(4, 'Pot', {
        type: 'savings',
        balance: 50,
        starting_balance: 50,
        starting_date: '2026-09-01',
      }),
      account(5, 'Spare', { balance: 0, starting_balance: 0, starting_date: null }),
      account(6, 'Broker', {
        type: 'ib',
        balance: 2092.5,
        starting_balance: 2000,
        starting_date: null,
      }),
      // Neither a row nor a starting date, and a balance stored apart from its starting balance.
      account(7, 'Float', { balance: 75, starting_balance: 0, starting_date: null }),
    ]
    const transactions = [
      tx({ account_id: 1, amount: 25, date: '2026-10-20' }),
      tx({ account_id: 1, type: 'income', amount: 300, date: '2026-11-05' }),
      tx({
        account_id: 1,
        transfer_account_id: 2,
        type: 'transfer',
        amount: 100,
        date: '2026-11-30',
        transfer_date: '2026-12-01',
      }),
      tx({ account_id: 3, amount: 40, date: '2026-11-15' }),
      tx({ account_id: 6, type: 'income', amount: 100, amount_local: 92.5, date: '2026-10-14' }),
    ]
    await v16With({ accounts, transactions })

    const { db: upgraded, adapter } = await openWithTodaysCode()
    expect(upgraded.version).toBe(DB_VERSION)
    const anchors = (await upgraded.getAll('account_anchors')) as Array<Record<string, any>>
    expect(anchors.map((a) => [a.account_id, a.as_of_date, a.balance, a.source])).toEqual([
      [1, '2026-10-01', 1003, 'migrated'],
      [2, '2026-11-30', 500, 'migrated'],
      [3, '2026-11-14', 200, 'migrated'],
      [4, '2026-09-01', 50, 'migrated'],
      [6, '2026-10-13', 2000, 'migrated'],
    ])

    // Every stored balance is as it was, and is the one its anchor and rows give.
    const stored = (await upgraded.getAll('accounts')) as Array<Record<string, any>>
    expect(stored.map((a) => a.balance)).toEqual(accounts.map((a) => a.balance))
    const byAccount = anchorsByAccount(anchors as never[])
    const rows = (await upgraded.getAll('transactions')) as never[]
    for (const a of stored) {
      expect(localComputedBalance(a as never, byAccount.get(a.id) ?? [], rows), a.name).toBeCloseTo(
        a.balance,
        2
      )
    }
    // An account with no anchor counts from its starting balance, which takes up the stored
    // balance where the two had come apart. No other starting balance moves.
    expect(stored.map((a) => [a.name, a.starting_balance])).toEqual(
      accounts.map((a) => [a.name, a.name === 'Float' ? 75 : a.starting_balance])
    )
    // Brokerage accounts start with the check off; no account has a tolerance of its own.
    expect(stored.map((a) => [a.name, a.drift_check, a.drift_tolerance])).toEqual([
      ['Everyday', 1, null],
      ['Savings', 1, null],
      ['Wallet', 1, null],
      ['Pot', 1, null],
      ['Spare', 1, null],
      ['Broker', 0, null],
      ['Float', 1, null],
    ])

    // Recomputing every balance from anchors and rows changes none of them.
    await adapter.recomputeBalances(1)
    const recomputed = (await upgraded.getAll('accounts')) as Array<Record<string, any>>
    for (const [i, a] of recomputed.entries()) {
      expect(a.balance, a.name).toBeCloseTo(accounts[i].balance as number, 2)
    }
  })
})
