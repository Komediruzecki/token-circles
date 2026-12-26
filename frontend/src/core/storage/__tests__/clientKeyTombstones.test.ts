/**
 * A deleted transaction's key in the local-first runtime (idb.ts KEY_TOMBSTONES_STORE,
 * handlers/transactions.ts), as the Worker keeps it (worker/test/transaction-key-tombstones.test.ts):
 * a create sent again with the key of a row the profile deleted is refused with 410 and
 * CLIENT_KEY_DELETED, and nothing is stored. Each path that deletes a keyed row leaves its
 * tombstone; deleting the profile and erasing everything leave none.
 *
 * Local-first answers every write itself, so its own entries never wait for a connection. The
 * rule is the same in both runtimes so that a key means the same thing wherever it lands.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { CLIENT_KEY } from '../../../../../shared/clientKey.messages'
import { CLIENT_KEY_DELETED } from '../../../../../shared/clientKeyDeleted'
import { getDB, KEY_TOMBSTONES_STORE } from '../idb.js'
import {
  clearAll,
  deleteAllTransactions,
  profileResetData,
  profilesDelete,
  transactionsBulk,
  transactionsCreate,
  transactionsDelete,
} from '../localHandlers.js'

const KEY = '3d9a7c21-6e4b-4f80-b15c-2a8e0f9d4c63'
const OTHER_KEY = '8b2e5f10-9c7d-4a36-a4e1-7f3c6d0b2e98'

async function seed() {
  const db = await getDB()
  for (const store of [
    'profiles',
    'transactions',
    'accounts',
    'categories',
    KEY_TOMBSTONES_STORE,
  ]) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Mine', created_at: '2026-01-01' })
  await db.add('profiles', { id: 2, name: 'Spare', created_at: '2026-01-01' })
  await db.add('accounts', {
    id: 11,
    profile_id: 1,
    name: 'Everyday',
    balance: 1000,
    starting_balance: 1000,
  })
  await db.add('categories', { id: 111, profile_id: 1, name: 'Groceries', type: 'expense' })
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  await seed()
})

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    description: 'Corner bakery',
    amount: 4.2,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: 111,
    currency: 'EUR',
    amount_local: 4.2,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    account_id: 11,
    client_key: KEY,
    ...overrides,
  }
}

async function saved(overrides: Record<string, unknown> = {}): Promise<number> {
  const answer = await transactionsCreate(entry(overrides))
  expect(answer.status).toBe(201)
  return ((await answer.json()) as { id: number }).id
}

async function rows(): Promise<Array<Record<string, unknown>>> {
  const all = (await (await getDB()).getAll('transactions')) as Array<Record<string, unknown>>
  return all.filter((row) => row.profile_id === 1)
}

async function tombstones(): Promise<Array<Record<string, unknown>>> {
  return (await (await getDB()).getAll(KEY_TOMBSTONES_STORE)) as Array<Record<string, unknown>>
}

async function balance(): Promise<number> {
  return ((await (await getDB()).get('accounts', 11)) as { balance: number }).balance
}

describe('an entry sent again after its row was deleted, local-first', () => {
  it('is refused with 410 and its code, and nothing is stored', async () => {
    const id = await saved()
    expect((await transactionsDelete({ p1: String(id) })).status).toBe(200)

    const again = await transactionsCreate(entry())

    expect(again.status).toBe(410)
    expect(await again.json()).toEqual({
      error: CLIENT_KEY.deleted,
      code: CLIENT_KEY_DELETED,
    })
    expect(await rows()).toEqual([])
    expect(await balance()).toBeCloseTo(1000, 2)
  })

  it('leaves another key free: a new entry saves as before', async () => {
    const id = await saved()
    await transactionsDelete({ p1: String(id) })

    const fresh = await transactionsCreate(entry({ client_key: OTHER_KEY }))

    expect(fresh.status).toBe(201)
    expect((await rows()).map((row) => row.client_key)).toEqual([OTHER_KEY])
    expect(await balance()).toBeCloseTo(1000 - 4.2, 2)
  })

  it('is refused by the add itself, for a write that skips the handler', async () => {
    const { IndexedDBAdapter, ClientKeyDeletedError } = await import('../idb.js')
    const id = await saved()
    await transactionsDelete({ p1: String(id) })
    const row = { ...entry(), profile_id: 1, created_at: '2026-12-18T10:00:00.000Z' }

    await expect(new IndexedDBAdapter().createTransaction(row as never)).rejects.toBeInstanceOf(
      ClientKeyDeletedError
    )
    expect(await rows()).toEqual([])
    expect(await balance()).toBeCloseTo(1000, 2)
  })
})

describe('each local path that deletes a keyed row', () => {
  it('one delete leaves its tombstone, with the instant it was deleted', async () => {
    const id = await saved()

    await transactionsDelete({ p1: String(id) })

    const [tombstone, ...more] = await tombstones()
    expect(more).toEqual([])
    expect(tombstone).toMatchObject({ profile_id: 1, client_key: KEY })
    expect(tombstone!.deleted_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it('a bulk delete leaves one for each keyed row, and none for a row with no key', async () => {
    const first = await saved()
    const second = await saved({ client_key: OTHER_KEY })
    const { client_key: _none, ...plain } = entry()
    const keyless = ((await (await transactionsCreate(plain)).json()) as { id: number }).id

    const answer = await transactionsBulk({ ids: [first, second, keyless], action: 'delete' })

    expect(answer.status).toBe(200)
    expect((await tombstones()).map((row) => row.client_key).sort()).toEqual(
      [KEY, OTHER_KEY].sort()
    )
    expect((await transactionsCreate(entry())).status).toBe(410)
  })

  it('deleting all transactions leaves them', async () => {
    await saved()
    await saved({ client_key: OTHER_KEY })

    expect((await deleteAllTransactions()).status).toBe(200)

    expect(await tombstones()).toHaveLength(2)
    expect((await transactionsCreate(entry())).status).toBe(410)
    expect(await rows()).toEqual([])
  })

  it("clearing the profile's data keeps them: an entry from before stays out", async () => {
    await saved()

    expect((await profileResetData()).status).toBe(200)

    expect(await tombstones()).toHaveLength(1)
  })

  it("deleting the profile leaves none of its own, and keeps another profile's", async () => {
    const id = await saved()
    await transactionsDelete({ p1: String(id) })
    await saved({ client_key: OTHER_KEY })
    await (
      await getDB()
    ).put(KEY_TOMBSTONES_STORE, {
      profile_id: 2,
      client_key: 'kept-for-spare-01',
      deleted_at: '2026-12-01T09:00:00.000Z',
    })

    expect((await profilesDelete({ p1: '1' })).status).toBe(200)

    expect((await tombstones()).map((row) => row.profile_id)).toEqual([2])
  })

  it('erasing everything leaves none', async () => {
    const id = await saved()
    await transactionsDelete({ p1: String(id) })
    await saved({ client_key: OTHER_KEY })

    expect((await clearAll()).status).toBe(200)

    expect(await tombstones()).toEqual([])
  })
})
