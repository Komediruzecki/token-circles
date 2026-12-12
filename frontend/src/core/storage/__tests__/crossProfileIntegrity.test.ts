import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { reportHandler } from '../handlers/reports'
import { tagsSummary } from '../handlers/tagRules'
import {
  transactionsBulk,
  transactionsDelete,
  transactionsList,
  transactionsUpdate,
} from '../handlers/transactions'
import { crossProfileTransferCreate, crossProfileTransferDelete } from '../handlers/transfers'
import { getDB } from '../idb'

beforeAll(async () => {
  await import('../localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))

  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    id: 1,
    profile_id: 1,
    name: 'Personal EUR',
    type: 'checking',
    balance: 1000,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('accounts', {
    id: 2,
    profile_id: 2,
    name: 'Joint EUR',
    type: 'checking',
    balance: 200,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('accounts', {
    id: 3,
    profile_id: 2,
    name: 'Joint USD',
    type: 'checking',
    balance: 300,
    currency: 'USD',
    created_at: '2026-01-01T00:00:00.000Z',
  })
})

describe('local-first cross-profile transfer integrity and summary parity', () => {
  it('rejects cross-currency transfers with 400 and rejects single-leg edits/deletes with 409', async () => {
    const mismatch = await crossProfileTransferCreate({
      from_profile_id: 1,
      from_account_id: 1,
      to_profile_id: 2,
      to_account_id: 3,
      amount: 100,
      date: '2026-04-01',
      role: 'borrowed',
    })
    expect(mismatch.status).toBe(400)

    const okRes = await crossProfileTransferCreate({
      from_profile_id: 1,
      from_account_id: 1,
      to_profile_id: 2,
      to_account_id: 2,
      amount: 250,
      date: '2026-04-02',
      description: 'Rent float',
      role: 'borrowed',
    })
    expect(okRes.status).toBe(201)
    const created = (await okRes.json()) as {
      transfer_group_id: string
      from_transaction_id: number
    }

    // Single-leg delete -> 409
    const delLeg = await transactionsDelete(
      { p1: String(created.from_transaction_id) },
      { 'X-Profile-Id': '1' }
    )
    expect(delLeg.status).toBe(409)

    // Single-leg amount edit -> 409
    const editAmount = await transactionsUpdate(
      { p1: String(created.from_transaction_id) },
      { amount: 999 },
      { 'X-Profile-Id': '1' }
    )
    expect(editAmount.status).toBe(409)

    // Safe notes edit -> 200
    const editNotes = await transactionsUpdate(
      { p1: String(created.from_transaction_id) },
      { notes: 'Verified' },
      { 'X-Profile-Id': '1' }
    )
    expect(editNotes.status).toBe(200)

    // Bulk delete -> 409
    const bulkDel = await transactionsBulk(
      { action: 'delete', ids: [created.from_transaction_id] },
      { 'X-Profile-Id': '1' }
    )
    expect(bulkDel.status).toBe(409)

    // Atomic reversal works cleanly
    const rev = await crossProfileTransferDelete({ p1: created.transfer_group_id })
    expect(rev.status).toBe(200)
  })

  it('nets combined-view cross-profile transfers in reports and transactionsList, and respects exclusions in tagsSummary', async () => {
    const db = await getDB()
    await db.add('categories', {
      id: 10,
      profile_id: 1,
      name: 'Groceries',
      type: 'expense',
      color: '#59d2a2',
      icon: 'cart',
      parent_id: null,
      tax_deductible: false,
      exclude_from_totals: false,
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('categories', {
      id: 11,
      profile_id: 1,
      name: 'Investments',
      type: 'expense',
      color: '#6366f1',
      icon: 'trending-up',
      parent_id: null,
      tax_deductible: false,
      exclude_from_totals: true,
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('tags', {
      id: 20,
      profile_id: 1,
      name: 'Trip',
      color: '#f59e0b',
      created_at: '2026-01-01T00:00:00.000Z',
    })
    await db.add('transactions', {
      id: 100,
      profile_id: 1,
      account_id: 1,
      category_id: 10,
      type: 'expense',
      amount: 75,
      currency: 'EUR',
      description: 'Groceries',
      date: '2026-04-05',
      tag_ids: [20],
      reconciled: false,
      created_at: '2026-04-05T10:00:00.000Z',
    })
    await db.add('transactions', {
      id: 101,
      profile_id: 1,
      account_id: 1,
      category_id: 11,
      type: 'expense',
      amount: 400,
      currency: 'EUR',
      description: 'ETF',
      date: '2026-04-06',
      tag_ids: [20],
      reconciled: false,
      created_at: '2026-04-06T10:00:00.000Z',
    })

    expect(
      (
        await crossProfileTransferCreate({
          from_profile_id: 1,
          from_account_id: 1,
          to_profile_id: 2,
          to_account_id: 2,
          amount: 500,
          date: '2026-04-07',
          description: 'Float',
          role: 'borrowed',
        })
      ).status
    ).toBe(201)

    // Reports P&L nets the 500 transfer pair and excludes the 400 investment
    const pl = (await (
      await reportHandler({
        path: '/api/reports/pl-summary',
        query: new URLSearchParams('year=2026'),
      })
    ).json()) as { income: { total: number }; expenses: { total: number } }
    expect(pl.income.total).toBe(0)
    expect(pl.expenses.total).toBe(75)

    // transactionsList with with_total=1, sort=amount_abs, exclude_excluded=1, net_transfers=1
    const listed = (await (
      await transactionsList(
        new URLSearchParams(
          'type=expense&exclude_excluded=1&net_transfers=1&sort=amount_abs&order=desc&limit=1&with_total=1'
        )
      )
    ).json()) as { rows: Array<{ description: string }>; total: number }
    expect(listed.total).toBe(1)
    expect(listed.rows[0]?.description).toBe('Groceries')

    // tagsSummary excludes excluded categories by default and includes when include_excluded=1
    const tagDef = (await (await tagsSummary(new URLSearchParams())).json()) as Array<{
      id: number
      expense: number
    }>
    expect(tagDef.find((t) => t.id === 20)?.expense).toBe(75)

    const tagIncl = (await (
      await tagsSummary(new URLSearchParams('include_excluded=1'))
    ).json()) as Array<{ id: number; expense: number }>
    expect(tagIncl.find((t) => t.id === 20)?.expense).toBe(475)
  })
})
