import { beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import {
  accountsCreate,
  categoriesCreate,
  dashboardCharts,
  dashboardMain,
  dashboardNetWorth,
  dashboardSummary,
  transactionsCreate,
} from '../localHandlers.js'

describe('localHandlers - dashboard', () => {
  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    const db = await getDB()
    await db.clear('profiles')
    await db.clear('transactions')
    await db.clear('categories')
    await db.clear('accounts')
    await db.clear('account_anchors')
    await db.clear('budgets')
    await db.clear('goals')
    await db.clear('loans')
    await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })

    // Seed an account
    await accountsCreate({
      name: 'Checking',
      type: 'checking',
      currency: 'EUR',
      balance: 5000,
      starting_balance: 5000,
    })

    // Seed a category
    await categoriesCreate({ name: 'Food', type: 'expense', color: '#ff0000' })

    // Seed transactions in current month
    await transactionsCreate({
      amount: 3000,
      type: 'income',
      date: '2026-05-01',
      description: 'Salary',
    })
    await transactionsCreate({
      amount: 150,
      type: 'expense',
      date: '2026-05-15',
      description: 'Groceries',
    })
  })

  it('gets main dashboard data', async () => {
    const params = new URLSearchParams({ year: '2026', month: '5' })
    const res = await dashboardMain(params)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.totalIncome).toBe(3000)
    expect(data.totalExpenses).toBe(150)
    expect(data.recentTransactions).toBeInstanceOf(Array)
    expect(data.expenseByCategory).toBeInstanceOf(Array)
    expect(data.balance).toBeDefined()
  })

  it('counts in the change under Net Worth only the accounts Net Worth sums, in cents', async () => {
    // An entry that names an account that is gone moved no balance still summed, so it moves no
    // change either. The Worker keeps the same rule (worker/test/dashboard-net-worth-change).
    const db = await getDB()
    const [checking] = await db.getAll('accounts')
    // 0.1 and 0.2 add up to 0.30000000000000004 in floating point.
    for (const amount of [0.1, 0.2]) {
      await transactionsCreate({
        amount,
        type: 'expense',
        date: '2026-05-10',
        description: 'Card',
        account_id: checking.id,
      })
    }
    await db.add('transactions', {
      profile_id: 1,
      amount: 50,
      type: 'expense',
      date: '2026-05-11',
      description: 'Old card',
      account_id: 99999,
    })
    const res = await dashboardMain(new URLSearchParams({ year: '2026', month: '5' }))
    const data = await res.json()
    // The seeded pay and groceries name no account, so only the card moved a balance. As text, so
    // the cents are exact: unrounded it reads -0.30000000000000004.
    expect(String(data.momBalanceDelta)).toBe('-0.3')
  })

  it('gets main dashboard with all-time flag', async () => {
    const params = new URLSearchParams({ all: 'true' })
    const res = await dashboardMain(params)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.totalIncome).toBeGreaterThanOrEqual(3000)
  })

  it('gets dashboard summary', async () => {
    const params = new URLSearchParams({ year: '2026', month: '5' })
    const res = await dashboardSummary(params)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.summary).toBeDefined()
    expect(data.summary.income).toBe(3000)
    expect(data.summary.expense).toBe(150)
    expect(data.summary.balance).toBe(2850)
    expect(data.recent).toBeInstanceOf(Array)
    expect(data.ytd).toBeDefined()
    expect(data.currency).toBe('EUR')
  })

  it('gets dashboard summary for a full year', async () => {
    const params = new URLSearchParams({ year: '2026' })
    const res = await dashboardSummary(params)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.summary.income).toBe(3000)
  })

  it('gets dashboard charts', async () => {
    const params = new URLSearchParams({ months: '6' })
    const res = await dashboardCharts(params)
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.byCategory).toBeUndefined()
    // Six bars, one for each month up to this one, with rows or without.
    expect(data.monthly).toHaveLength(6)
    expect(data.cashFlow).toBeInstanceOf(Array)
  })

  it('charts the window it is asked for, and ignores one that is not two dates in order', async () => {
    // From the 12th: the expense on the 15th counts, those on the 10th and 11th do not.
    const lateMay = await (
      await dashboardCharts(new URLSearchParams({ from: '2026-05-12', to: '2026-05-31' }))
    ).json()
    expect(lateMay.monthly).toEqual([{ month: '2026-05', income: 0, expense: 150 }])
    const before = await (
      await dashboardCharts(new URLSearchParams({ from: '2025-01-01', to: '2025-12-31' }))
    ).json()
    // A year with no rows still has its twelve bars, each at 0.
    expect(before.monthly).toHaveLength(12)
    expect(
      before.monthly.every(
        (m: { income: number; expense: number }) => m.income === 0 && m.expense === 0
      )
    ).toBe(true)
    const junk = await (
      await dashboardCharts(new URLSearchParams({ from: '2026-05-31', to: '2026-05-01' }))
    ).json()
    expect(junk.monthly).toBeInstanceOf(Array)
  })

  it('gets net worth', async () => {
    const res = await dashboardNetWorth(new URLSearchParams())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.totalNetWorth).toBeDefined()
    expect(data.accounts).toBeInstanceOf(Array)
    expect(data.timeline).toBeInstanceOf(Array)
  })
})
