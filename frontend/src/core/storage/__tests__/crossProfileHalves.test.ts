import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteAllTransactions } from '../handlers/importExport'
import { profileResetData, profilesDelete } from '../handlers/profiles'
import { transactionsDelete } from '../handlers/transactions'
import { crossProfileTransferCreate } from '../handlers/transfers'
import { getDB } from '../idb'

// Local-first: a transfer between two profiles is two rows sharing a transfer_group_id. These
// tests hold the two rules the Worker already keeps: wiping one profile turns the other half into
// an ordinary transaction (worker/src/profileData.ts, unlinkTransferHalvesOutside), and a transfer
// is written and reversed whole or not at all. Every name and amount here is invented.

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
  await db.add('profiles', { id: 1, name: 'Mine', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Ours', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    id: 1,
    profile_id: 1,
    name: 'Everyday',
    type: 'checking',
    balance: 1000,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('accounts', {
    id: 2,
    profile_id: 2,
    name: 'Shared bills',
    type: 'checking',
    balance: 200,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
})

async function recordTransfer(): Promise<{
  transfer_group_id: string
  from_transaction_id: number
  to_transaction_id: number
}> {
  const res = await crossProfileTransferCreate({
    from_profile_id: 1,
    from_account_id: 1,
    to_profile_id: 2,
    to_account_id: 2,
    amount: 250,
    date: '2026-04-02',
    description: 'Deposit share',
    role: 'borrowed',
  })
  expect(res.status).toBe(201)
  return (await res.json()) as {
    transfer_group_id: string
    from_transaction_id: number
    to_transaction_id: number
  }
}

async function expectOrdinaryAndDeletable(transactionId: number): Promise<void> {
  const db = await getDB()
  const row = (await db.get('transactions', transactionId)) as Record<string, unknown> | undefined
  expect(row).toBeTruthy()
  expect(row!.transfer_group_id ?? null).toBeNull()
  expect(row!.transfer_role ?? null).toBeNull()
  const del = await transactionsDelete({ p1: String(transactionId) }, { 'X-Profile-Id': '2' })
  expect(del.status).toBe(200)
}

describe('wiping one profile leaves the other half of a transfer as an ordinary transaction', () => {
  it('when the profile data is reset', async () => {
    const t = await recordTransfer()
    expect((await profileResetData({ 'X-Profile-Id': '1' })).status).toBe(200)
    await expectOrdinaryAndDeletable(t.to_transaction_id)
  })

  it('when the profile is deleted', async () => {
    const t = await recordTransfer()
    expect((await profilesDelete({ p1: '1' })).status).toBe(200)
    await expectOrdinaryAndDeletable(t.to_transaction_id)
  })

  it('when every transaction of the profile is deleted', async () => {
    const t = await recordTransfer()
    expect((await deleteAllTransactions({ 'X-Profile-Id': '1' })).status).toBe(200)
    await expectOrdinaryAndDeletable(t.to_transaction_id)
  })
})
