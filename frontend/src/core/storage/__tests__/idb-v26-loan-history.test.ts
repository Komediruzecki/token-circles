/**
 * IndexedDB version 26 (mirrors worker migration 0070): a loan's linked payments and its "Not this
 * loan" decisions. A database at 25 gets both stores with their indexes and keeps every row it had;
 * one row per transaction, due date and role, as the Worker's unique index. Invented names and amounts.
 */
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateBackupForLocalRestore } from '../backup'
import { DB_VERSION } from '../dbVersion'
import { createV12Schema } from './v12Schema'
import type { IDBPDatabase } from 'idb'

const DB_NAME = 'finance-manager'

describe('loan history in IndexedDB', () => {
  let db: IDBPDatabase | null = null

  afterEach(async () => {
    db?.close()
    db = null
    await deleteDB(DB_NAME)
    vi.resetModules()
  })

  async function openWithTodaysCode(): Promise<IDBPDatabase> {
    vi.resetModules()
    const fresh = await import('../idb.js')
    db = (await fresh.getDB()) as unknown as IDBPDatabase
    return db
  }

  it('is version 26', () => {
    expect(DB_VERSION).toBe(26)
  })

  it('upgrades a v25 database with both stores and keeps its rows', async () => {
    await deleteDB(DB_NAME)
    const v25 = await openDB(DB_NAME, 25, {
      upgrade(upgrading) {
        createV12Schema(upgrading)
      },
    })
    await v25.put('profiles', { id: 1, name: 'Example' })
    await v25.put('loans', { id: 3, profile_id: 1, name: 'Car loan', principal: 9000 })
    await v25.put('transactions', {
      id: 7,
      profile_id: 1,
      type: 'expense',
      amount: 211.4,
      date: '2026-11-05',
    })
    v25.close()

    const opened = await openWithTodaysCode()
    expect(opened.version).toBe(26)
    for (const store of ['loan_payments', 'loan_match_decisions']) {
      expect(opened.objectStoreNames.contains(store)).toBe(true)
    }
    const tx = opened.transaction(['loan_payments', 'loan_match_decisions'])
    expect([...tx.objectStore('loan_payments').indexNames].sort()).toEqual([
      'by_loan',
      'by_outside',
      'by_payment',
      'by_profile',
      'by_transaction',
    ])
    expect([...tx.objectStore('loan_match_decisions').indexNames].sort()).toEqual([
      'by_loan',
      'by_pair',
      'by_profile',
      'by_transaction',
    ])
    await tx.done
    expect(await opened.get('loans', 3)).toMatchObject({ name: 'Car loan' })
    expect(await opened.get('transactions', 7)).toMatchObject({ amount: 211.4 })
  })

  it('holds a transaction once per due date and role, and any number paid another way', async () => {
    await deleteDB(DB_NAME)
    const opened = await openWithTodaysCode()
    const row = {
      profile_id: 1,
      loan_id: 3,
      transaction_id: 7,
      due_date: '2026-11-05',
      role: 'installment',
      amount: 211.4,
      found_by: 'matcher',
      run_id: 'r1',
    }
    await opened.add('loan_payments', row)
    await expect(opened.add('loan_payments', { ...row, run_id: 'r2' })).rejects.toThrow()
    // One charge for two installments: the next due date too.
    await opened.add('loan_payments', { ...row, due_date: '2026-12-05' })
    await opened.add('loan_payments', { ...row, transaction_id: null, due_date: '2026-10-05' })
    await opened.add('loan_payments', { ...row, transaction_id: null, due_date: '2026-09-05' })
    expect(await opened.count('loan_payments')).toBe(4)
    // Paid another way once per date and role: the key only such a row carries.
    const outside = {
      ...row,
      transaction_id: null,
      due_date: '2026-08-05',
      outside_key: '3|2026-08-05|installment',
    }
    await opened.add('loan_payments', outside)
    await expect(opened.add('loan_payments', { ...outside, run_id: 'r3' })).rejects.toThrow()
    expect(await opened.count('loan_payments')).toBe(5)
  })

  it('refuses a backup that marks one date of a loan as paid another way twice, naming the row', () => {
    const outside = {
      id: 1,
      profile_id: 1,
      loan_id: 3,
      transaction_id: null,
      due_date: '2026-08-05',
      role: 'installment',
      amount: 211.4,
      found_by: 'person',
      run_id: 'r1',
    }
    const file = (loanPayments: object[]) => ({
      version: '3.0.0',
      export_date: '2026-12-22T00:00:00.000Z',
      storage_mode: 'serverless' as const,
      profiles: [{ id: 1, name: 'Main' }],
      categories: [],
      accounts: [],
      transactions: [],
      budgets: [],
      goals: [],
      loans: [{ id: 3, profile_id: 1, name: 'Car loan' }],
      loanPayments,
      settings: {},
    })
    expect(() => {
      validateBackupForLocalRestore(file([outside, { ...outside, id: 2, role: 'fee' }]))
    }).not.toThrow()
    expect(() => {
      validateBackupForLocalRestore(file([outside, { ...outside, id: 2, run_id: 'r2' }]))
    }).toThrow('loanPayments[1] marks 2026-08-05 of loan 3 as paid another way twice')
  })
})
