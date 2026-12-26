import { beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import {
  categoriesCreate,
  categoriesList,
  clearAll,
  deleteAllCategories,
  deleteAllTransactions,
  exportAll,
  exportByType,
  importData,
  transactionsCreate,
  transactionsList,
} from '../localHandlers.js'

describe('localHandlers - export/import', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.clear('profiles')
    await db.clear('transactions')
    await db.clear('categories')
    await db.clear('accounts')
    await db.clear('budgets')
    await db.clear('goals')
    await db.clear('loans')
    await db.clear('settings')
    await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
  })

  it('exports all data', async () => {
    await categoriesCreate({ name: 'Food', type: 'expense', color: '#ff0000' })
    await transactionsCreate({
      amount: 50,
      type: 'expense',
      date: '2026-05-20',
      description: 'Lunch',
    })

    const res = await exportAll()
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.version).toBeDefined()
    expect(data.export_date).toBeDefined()
    expect(data.transactions).toBeInstanceOf(Array)
    expect(data.categories).toBeInstanceOf(Array)
    expect(data.transactions.length).toBeGreaterThanOrEqual(1)
  })

  it('exports by type as JSON', async () => {
    await transactionsCreate({
      amount: 100,
      type: 'income',
      date: '2026-05-01',
      description: 'Salary',
    })

    const res = await exportByType({ p1: 'transactions' }, new URLSearchParams({ format: 'json' }))
    expect(res.status).toBe(200)
    // The list of rows, with the Worker's columns (shared/exportColumns.ts), not the backup's.
    expect(await res.json()).toEqual([
      expect.objectContaining({ date: '2026-05-01', description: 'Salary', amount: 100 }),
    ])
  })

  it('exports transactions as CSV', async () => {
    await transactionsCreate({
      amount: 42,
      type: 'expense',
      date: '2026-05-15',
      description: 'Coffee',
    })

    const res = await exportByType({ p1: 'transactions' }, new URLSearchParams({ format: 'csv' }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('date,description,amount,type,currency')
  })

  it('exports categories, budgets, accounts, loans, and recurring as CSV', async () => {
    const categoriesRes = await exportByType(
      { p1: 'categories' },
      new URLSearchParams({ format: 'csv' })
    )
    expect(categoriesRes.status).toBe(200)
    expect(await categoriesRes.text()).toContain('name,color,icon,type,parent_id')

    const budgetsRes = await exportByType({ p1: 'budgets' }, new URLSearchParams({ format: 'csv' }))
    expect(budgetsRes.status).toBe(200)
    expect(await budgetsRes.text()).toContain('id,category_id,amount,period')

    const accountsRes = await exportByType(
      { p1: 'accounts' },
      new URLSearchParams({ format: 'csv' })
    )
    expect(accountsRes.status).toBe(200)
    expect(await accountsRes.text()).toContain('name,type,currency,balance,notes')

    const loansRes = await exportByType({ p1: 'loans' }, new URLSearchParams({ format: 'csv' }))
    expect(loansRes.status).toBe(200)
    expect(await loansRes.text()).toContain('name,principal,interest_rate')

    const recurringRes = await exportByType(
      { p1: 'recurring' },
      new URLSearchParams({ format: 'csv' })
    )
    expect(recurringRes.status).toBe(200)
    expect(await recurringRes.text()).toContain('description,amount,type,frequency')
  })

  it('imports data', async () => {
    const importPayload = {
      version: '2.0.0',
      export_date: '2026-01-01',
      storage_mode: 'serverless',
      profiles: [{ id: 1, name: 'Imported', created_at: '2026-01-01' }],
      categories: [{ id: 1, name: 'Imported Cat', type: 'expense', color: '#aaa', profile_id: 1 }],
      transactions: [],
      accounts: [],
      budgets: [],
      goals: [],
      loans: [],
      settings: { currency: 'USD' },
    }
    const res = await importData(importPayload)
    expect(res.status).toBe(200)
    // The Worker's answer: one profile, one category and the currency, and the profile restored.
    // Local-first has no households, so no profile comes back private.
    const restored = Number(localStorage.getItem('currentProfileId'))
    expect(await res.json()).toEqual({
      profiles_restored: 1,
      rows_restored: 2,
      first_profile_id: restored,
      profile_ids: [restored],
      profiles_made_private: [],
      receipts_without_file: [],
      accounts_relabelled: [],
    })
  })

  it('rejects invalid import body', async () => {
    const res = await importData(null)
    expect(res.status).toBe(400)
  })
})

describe('localHandlers - data management', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.clear('profiles')
    await db.clear('transactions')
    await db.clear('categories')
    await db.clear('accounts')
    await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
  })

  it('deletes all transactions', async () => {
    await transactionsCreate({
      amount: 100,
      type: 'expense',
      date: '2026-05-20',
      description: 'Test',
    })

    const res = await deleteAllTransactions()
    expect(res.status).toBe(200)

    const listRes = await transactionsList(new URLSearchParams())
    const list = await listRes.json()
    expect(list).toHaveLength(0)
  })

  it('resets categories to defaults', async () => {
    await categoriesCreate({ name: 'Custom', type: 'expense', color: '#000' })

    const res = await deleteAllCategories()
    expect(res.status).toBe(200)

    const listRes = await categoriesList(new URLSearchParams())
    const list = await listRes.json()
    // Should have default categories, not the custom one
    const names = list.map((c: any) => c.name)
    expect(names).not.toContain('Custom')
    expect(names).toContain('Housing')
    // Groceries and Eating out took the place of Food.
    expect(names).toContain('Groceries')
    expect(names).toContain('Eating out')
    expect(names).not.toContain('Food')
  })

  it('clears all data', async () => {
    await transactionsCreate({
      amount: 100,
      type: 'expense',
      date: '2026-05-20',
      description: 'Test',
    })
    await categoriesCreate({ name: 'Custom', type: 'expense', color: '#000' })

    const res = await clearAll()
    expect(res.status).toBe(200)

    const db = await getDB()
    const txns = await db.getAll('transactions')
    expect(txns).toHaveLength(0)
  })
})
