/**
 * A quick entry's key in the local-first runtime (handlers/transactions.ts, idb.ts
 * `by_client_key`), as the Worker keeps it (worker/test/transaction-client-key.test.ts): one
 * transaction per key in a profile, and a create sent again with its key is answered with the
 * row stored the first time.
 *
 * Local-first answers every write itself, so its own quick entries never wait for a connection
 * (core/entryQueue.ts). The rule is the same for both runtimes so that an entry means the same
 * thing wherever it lands.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { transactionsCreate } from '../localHandlers.js'

const KEY = '0f8c2b1e-5d4a-4c39-9e27-7b1a6c3d2e10'

async function seed() {
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'accounts', 'categories']) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Mine', created_at: '2026-01-01' })
  await db.add('profiles', { id: 2, name: 'Household', created_at: '2026-01-01' })
  await db.add('accounts', {
    id: 11,
    profile_id: 1,
    name: 'Everyday',
    balance: 1000,
    starting_balance: 1000,
  })
  await db.add('accounts', {
    id: 22,
    profile_id: 2,
    name: 'Shared',
    balance: 500,
    starting_balance: 500,
  })
  await db.add('categories', { id: 111, profile_id: 1, name: 'Groceries', type: 'expense' })
  await db.add('categories', { id: 222, profile_id: 2, name: 'Groceries', type: 'expense' })
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  await seed()
})

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    description: 'Market run',
    amount: 23.5,
    date: '2026-12-18',
    beneficiary: '',
    payor: '',
    category_id: 111,
    currency: 'EUR',
    amount_local: 23.5,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    account_id: 11,
    client_key: KEY,
    ...overrides,
  }
}

async function rowsIn(profileId: number) {
  const all = (await (await getDB()).getAll('transactions')) as Array<Record<string, unknown>>
  return all.filter((row) => row.profile_id === profileId)
}

async function balanceOf(id: number): Promise<number> {
  return ((await (await getDB()).get('accounts', id)) as { balance: number }).balance
}

describe('a quick entry sent again with its key, local-first', () => {
  it('is answered with the row stored the first time, and lands once', async () => {
    const first = await transactionsCreate(entry())
    expect(first.status).toBe(201)
    const saved = (await first.json()) as { id: number }

    const again = await transactionsCreate(entry())

    expect(again.status).toBe(200)
    expect(((await again.json()) as { id: number }).id).toBe(saved.id)
    const rows = await rowsIn(1)
    expect(rows).toHaveLength(1)
    expect(rows[0].client_key).toBe(KEY)
    expect(await balanceOf(11)).toBeCloseTo(1000 - 23.5, 2)
  })

  it('keeps keys apart by profile', async () => {
    await transactionsCreate(entry())

    const elsewhere = await transactionsCreate(entry({ category_id: 222, account_id: 22 }), {
      'X-Profile-Id': '2',
    })

    expect(elsewhere.status).toBe(201)
    expect(await rowsIn(1)).toHaveLength(1)
    expect(await rowsIn(2)).toHaveLength(1)
  })

  it('stores entries with no key as before, as many as are sent', async () => {
    const { client_key: _none, ...plain } = entry()
    await transactionsCreate(plain)
    await transactionsCreate(plain)

    const rows = await rowsIn(1)
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.client_key === undefined)).toBe(true)
  })

  it('refuses a key that is not one, at its field', async () => {
    const refused = await transactionsCreate(entry({ client_key: 'not a key; drop it' }))

    expect(refused.status).toBe(400)
    const body = (await refused.json()) as { fields: Record<string, string> }
    expect(body.fields.client_key).toBe("This entry's key isn't one Token Circles can use.")
    expect(await rowsIn(1)).toEqual([])
  })

  it('answers two sends of one key at once with one row', async () => {
    const [a, b] = await Promise.all([transactionsCreate(entry()), transactionsCreate(entry())])

    const ids = [((await a.json()) as { id: number }).id, ((await b.json()) as { id: number }).id]
    expect(ids[0]).toBe(ids[1])
    expect(await rowsIn(1)).toHaveLength(1)
    expect(await balanceOf(11)).toBeCloseTo(1000 - 23.5, 2)
  })

  it('has the store itself refuse a second row with a key the profile holds', async () => {
    const adapter = new IndexedDBAdapter()
    const row = { ...entry(), profile_id: 1, created_at: 'now', updated_at: 'now' }
    await adapter.createTransaction(row as never)

    await expect(adapter.createTransaction(row as never)).rejects.toThrow()
    expect(await rowsIn(1)).toHaveLength(1)
  })
})
