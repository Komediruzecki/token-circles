/**
 * IndexedDB version 22 (mirrors worker migration 0057's unique index): a loan has one payment bill,
 * held by a unique index on bills.loan_id. A bill that names no loan (null) is not in the index,
 * so any number of them can. An older database holding two bills naming one loan keeps the bill
 * the Loans page reads (shared/loanPayments.ts paymentBillOf: an active one, the lowest id first)
 * and lets the others go. Invented names and amounts only.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

type Row = Record<string, unknown>

/**
 * A database at `version` with the stores of v21 as the app shipped them, holding the bills given:
 * no unique index on bills.loan_id. A version above 22 stands for a build that took a later number
 * first (the offline entry queue's v23) and never ran this stack's v22.
 */
async function v21With(bills: Row[], version = 21) {
  await deleteDB(DB_NAME)
  const v21 = await openDB(DB_NAME, version, {
    upgrade(upgrading, _old, _new, upgradeTx) {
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
      // v23, the quick entry's key (main's upgrade, worker migration 0059).
      if (version >= 23) {
        upgradeTx
          .objectStore('transactions')
          .createIndex('by_client_key', ['profile_id', 'client_key'], { unique: true })
      }
      const payments = upgrading.createObjectStore('bill_payments', {
        keyPath: 'id',
        autoIncrement: true,
      })
      payments.createIndex('by_profile', 'profile_id')
      payments.createIndex('by_bill', 'bill_id')
      payments.createIndex('by_bill_occurrence', ['bill_id', 'occurrence'], { unique: true })
      payments.createIndex('by_transaction', 'transaction_id', { unique: true })
      const decisions = upgrading.createObjectStore('bill_match_decisions', {
        keyPath: 'id',
        autoIncrement: true,
      })
      decisions.createIndex('by_profile', 'profile_id')
      decisions.createIndex('by_bill', 'bill_id')
      decisions.createIndex('by_transaction', 'transaction_id')
      decisions.createIndex('by_pair', ['bill_id', 'transaction_id'], { unique: true })
    },
  })
  await v21.put('profiles', { id: 1, name: 'Example' })
  for (const bill of bills) await v21.put('bills', bill)
  v21.close()
}

const bill = (id: number, name: string, extra: Row = {}): Row => ({
  id,
  profile_id: 1,
  name,
  amount: 640,
  frequency: 'monthly',
  due_date: '2026-12-10',
  type: 'bill',
  is_active: 1,
  loan_id: null,
  ...extra,
})

describe('bills.loan_id in IndexedDB', () => {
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

  it('names a loan on one bill at most, and no loan on any number', async () => {
    await deleteDB(DB_NAME)
    const opened = await openWithTodaysCode()
    await opened.add('bills', bill(1, 'Car loan', { loan_id: 5 }))
    await expect(opened.add('bills', bill(2, 'Car loan again', { loan_id: 5 }))).rejects.toThrow()
    await opened.add('bills', bill(3, 'Water'))
    await opened.add('bills', bill(4, 'Power'))
    expect(((await opened.getAll('bills')) as Row[]).map((b) => [b.id, b.loan_id])).toEqual([
      [1, 5],
      [3, null],
      [4, null],
    ])
  })

  it('upgrades a v21 database that has two bills naming one loan, keeping the one the Loans page reads', async () => {
    await v21With([
      bill(1, 'Car loan (paused)', { loan_id: 5, is_active: 0 }),
      bill(2, 'Car loan', { loan_id: 5 }),
      bill(3, 'Car loan, again', { loan_id: 5 }),
      bill(4, 'Home loan', { loan_id: 6 }),
      bill(5, 'Water'),
    ])
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(24)
    // Both blocks ran: main's v23 index and this stack's.
    expect(
      Array.from(upgraded.transaction('transactions').objectStore('transactions').indexNames)
    ).toContain('by_client_key')
    expect(((await upgraded.getAll('bills')) as Row[]).map((b) => [b.id, b.loan_id])).toEqual([
      [1, null],
      [2, 5],
      [3, null],
      [4, 6],
      [5, null],
    ])
    await expect(
      upgraded.add('bills', bill(6, 'Home loan again', { loan_id: 6 }))
    ).rejects.toThrow()
  })

  it("upgrades main's v23 database, which has the quick entry's index and not this one", async () => {
    await v21With(
      [
        bill(1, 'Car loan', { loan_id: 5 }),
        bill(2, 'Car loan, again', { loan_id: 5 }),
        bill(3, 'Water'),
      ],
      23
    )
    const upgraded = await openWithTodaysCode()
    expect(upgraded.version).toBe(24)
    expect(Array.from(upgraded.transaction('bills').objectStore('bills').indexNames)).toContain(
      'by_loan'
    )
    expect(((await upgraded.getAll('bills')) as Row[]).map((b) => [b.id, b.loan_id])).toEqual([
      [1, 5],
      [2, null],
      [3, null],
    ])
    await expect(
      upgraded.add('bills', bill(4, 'Car loan, a third', { loan_id: 5 }))
    ).rejects.toThrow()
  })

  it('makes the index and repairs the duplicates on a database a later build moved past this one without them', async () => {
    const { DB_VERSION } = await import('../dbVersion.js')
    await v21With(
      [
        bill(1, 'Car loan', { loan_id: 5 }),
        bill(2, 'Car loan, again', { loan_id: 5 }),
        bill(3, 'Water'),
      ],
      DB_VERSION + 1
    )
    vi.resetModules()
    const { upgradeSchema } = await import('../idb.js')
    db = (await openDB(DB_NAME, DB_VERSION + 2, {
      upgrade: (upgrading, oldVersion, newVersion, tx) =>
        upgradeSchema(upgrading as never, oldVersion, newVersion, tx),
    })) as unknown as IDBPDatabase
    expect(db.version).toBe(DB_VERSION + 2)
    expect(Array.from(db.transaction('bills').objectStore('bills').indexNames)).toContain('by_loan')
    expect(((await db.getAll('bills')) as Row[]).map((b) => [b.id, b.loan_id])).toEqual([
      [1, 5],
      [2, null],
      [3, null],
    ])
    await expect(db.add('bills', bill(4, 'Car loan, a third', { loan_id: 5 }))).rejects.toThrow()
  })
})
