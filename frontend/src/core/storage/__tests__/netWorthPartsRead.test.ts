/**
 * GET /api/dashboard/net-worth?parts=1 in local-first: the parts and the rows, with no
 * transaction read. Accounts and a loan's form ask it on every open, and the full answer walks
 * every transaction for its timeline. Invented names and amounts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adapter } from '../handlers/helpers'
import { getDB } from '../idb.js'
import { accountsCreate, dashboardNetWorth, loansCreate } from '../localHandlers.js'

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'accounts', 'loans', 'account_anchors']) {
    await db.clear(store as never)
  }
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
})

describe('the parts of net worth alone', () => {
  it('reads no transaction, and answers the figures the full read does', async () => {
    await accountsCreate({ name: 'Sample Current', type: 'giro', starting_balance: 1000 })
    await accountsCreate({
      name: 'Sample Flat',
      type: 'property',
      balance: 90000,
      starting_date: '2020-01-01',
    })
    await loansCreate({
      name: 'Sample Loan',
      principal: 60000,
      interest_rate: 0,
      term_months: 12,
      start_date: '2090-01-01',
      payout_date: '2020-01-01',
    })
    const full = await (await dashboardNetWorth()).json()
    const read = vi.spyOn(adapter, 'listTransactions')
    const parts = await (await dashboardNetWorth(new URLSearchParams('parts=1'))).json()
    expect(read).not.toHaveBeenCalled()
    expect(parts).toMatchObject({
      totalNetWorth: 31000,
      money: 1000,
      property: 90000,
      loans: 60000,
    })
    expect(parts.totalNetWorth).toBe(full.totalNetWorth)
    expect(parts.loanLines).toEqual(full.loanLines)
    expect(parts.timeline).toEqual([])
  })
})
