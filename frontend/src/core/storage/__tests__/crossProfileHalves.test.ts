import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAllTransactions } from '../handlers/importExport'
import { profileResetData, profilesDelete } from '../handlers/profiles'
import { transactionsBulk, transactionsDelete, transactionsUpdate } from '../handlers/transactions'
import { crossProfileTransferCreate, crossProfileTransferDelete } from '../handlers/transfers'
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

afterEach(() => {
  vi.restoreAllMocks()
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

async function balances(): Promise<number[]> {
  const db = await getDB()
  return [(await db.get('accounts', 1))!.balance, (await db.get('accounts', 2))!.balance]
}

/** Make the Nth call of `method` on the transactions store throw, as a full disk or a closed tab would. */
function failNthTransactionsCall(method: 'add' | 'delete', n: number): void {
  const proto = IDBObjectStore.prototype as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >
  const original = proto[method]!
  let calls = 0
  vi.spyOn(proto, method).mockImplementation(function (this: IDBObjectStore, ...args: unknown[]) {
    if (this.name === 'transactions') {
      calls += 1
      if (calls === n) throw new DOMException('The disk is full', 'QuotaExceededError')
    }
    return original.apply(this, args)
  })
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

describe('a transfer is written and reversed whole', () => {
  it('saves neither half, and moves no balance, when the second half cannot be saved', async () => {
    failNthTransactionsCall('add', 2)
    await expect(
      crossProfileTransferCreate({
        from_profile_id: 1,
        from_account_id: 1,
        to_profile_id: 2,
        to_account_id: 2,
        amount: 250,
        date: '2026-04-02',
        role: 'borrowed',
      })
    ).rejects.toThrow()
    vi.restoreAllMocks()

    const db = await getDB()
    expect(await db.count('transactions')).toBe(0)
    expect(await balances()).toEqual([1000, 200])
  })

  it('keeps both halves and both balances when a reversal stops part way', async () => {
    const t = await recordTransfer()
    expect(await balances()).toEqual([750, 450])

    failNthTransactionsCall('delete', 2)
    await expect(crossProfileTransferDelete({ p1: t.transfer_group_id })).rejects.toThrow()
    vi.restoreAllMocks()

    const db = await getDB()
    expect(await db.get('transactions', t.from_transaction_id)).toBeTruthy()
    expect(await db.get('transactions', t.to_transaction_id)).toBeTruthy()
    expect(await balances()).toEqual([750, 450])

    // And the reversal still works once nothing gets in its way.
    expect((await crossProfileTransferDelete({ p1: t.transfer_group_id })).status).toBe(200)
    expect(await db.count('transactions')).toBe(0)
    expect(await balances()).toEqual([1000, 200])
  })
})

// A half whose partner is gone (a wipe before the unlink above left some) can never be reversed:
// Who owes whom lists only whole transfers. The Worker frees such a half, and both halves of a
// transfer that nobody can reverse any more (worker/src/transfer-halves.ts); local-first holds
// every profile, so a missing partner is the only way a half gets there.
describe('a half whose other half is gone', () => {
  async function orphan(): Promise<number> {
    const t = await recordTransfer()
    const db = await getDB()
    await db.delete('transactions', t.to_transaction_id)
    return t.from_transaction_id
  }

  it('can be deleted, which puts its own balance back', async () => {
    const id = await orphan()
    const del = await transactionsDelete({ p1: String(id) }, { 'X-Profile-Id': '1' })
    expect(del.status).toBe(200)
    expect(await balances()).toEqual([1000, 450])
  })

  it('can be edited, and the edit drops its link', async () => {
    const id = await orphan()
    const edit = await transactionsUpdate(
      { p1: String(id) },
      { amount: 100 },
      { 'X-Profile-Id': '1' }
    )
    expect(edit.status).toBe(200)
    const db = await getDB()
    const row = (await db.get('transactions', id)) as Record<string, unknown>
    expect(row).toMatchObject({ amount: 100, transfer_group_id: null, transfer_role: null })
    expect(await balances()).toEqual([900, 450])
  })

  it('goes through a bulk edit and a bulk delete', async () => {
    const id = await orphan()
    const edit = await transactionsBulk(
      { ids: [id], action: 'update', data: { description: 'Deposit share, settled' } },
      { 'X-Profile-Id': '1' }
    )
    expect(edit.status).toBe(200)
    const db = await getDB()
    expect(await db.get('transactions', id)).toMatchObject({ transfer_group_id: null })
    const del = await transactionsBulk({ ids: [id], action: 'delete' }, { 'X-Profile-Id': '1' })
    expect(del.status).toBe(200)
    expect(await balances()).toEqual([1000, 450])
  })

  it('stays locked while the other half is there', async () => {
    const t = await recordTransfer()
    const del = await transactionsDelete(
      { p1: String(t.from_transaction_id) },
      { 'X-Profile-Id': '1' }
    )
    expect(del.status).toBe(409)
    expect(await balances()).toEqual([750, 450])
  })
})
