/**
 * The local-first side of a key bound to its body (handlers/transactions.ts), as the Worker binds
 * it (worker/test/client-key-fingerprint.test.ts): the same body sent again is answered with the
 * stored row, another body is refused with 422, the stored row's id and CLIENT_KEY_REUSED, a row
 * stored before the fingerprint is answered as before, and two sends of one key at once compare
 * the same way.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { CLIENT_KEY_REUSED } from '../../../../../shared/clientKey'
import { getDB } from '../idb.js'
import { transactionsCreate } from '../localHandlers.js'

const KEY = '3c1d9a7e-2b4f-4e8a-9c61-5d0e7f2a8b13'
const OLD_KEY = '7a2e4c90-1f3b-4d6a-8e25-9b0c1d3e5f47'

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'accounts', 'categories']) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Mine', created_at: '2026-01-01' })
  await db.add('accounts', {
    id: 11,
    profile_id: 1,
    name: 'Everyday',
    balance: 1000,
    starting_balance: 1000,
  })
  await db.add('categories', { id: 111, profile_id: 1, name: 'Groceries', type: 'expense' })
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

async function rows(): Promise<Array<{ id: number; amount: number }>> {
  const all = (await (await getDB()).getAll('transactions')) as Array<{
    id: number
    amount: number
  }>
  return all.map(({ id, amount }) => ({ id, amount }))
}

async function balance(): Promise<number> {
  return ((await (await getDB()).get('accounts', 11)) as { balance: number }).balance
}

describe('a key sent again, local-first', () => {
  it('with the same body is answered with the row it stored', async () => {
    const saved = (await (await transactionsCreate(entry())).json()) as { id: number }
    const { client_key, amount, ...rest } = entry()

    const again = await transactionsCreate({ amount, client_key, ...rest })

    expect(again.status).toBe(200)
    expect(((await again.json()) as { id: number }).id).toBe(saved.id)
    expect(await rows()).toEqual([{ id: saved.id, amount: 23.5 }])
  })

  it('with another body is refused with 422, the stored row and the code, and changes nothing', async () => {
    const saved = (await (await transactionsCreate(entry())).json()) as { id: number }

    const corrected = await transactionsCreate(entry({ amount: 32.5, amount_local: 32.5 }))

    expect(corrected.status).toBe(422)
    const answer = (await corrected.json()) as { code?: string; id?: number; error?: string }
    expect(answer.code).toBe(CLIENT_KEY_REUSED)
    expect(answer.id).toBe(saved.id)
    expect(typeof answer.error).toBe('string')
    expect(await rows()).toEqual([{ id: saved.id, amount: 23.5 }])
    expect(await balance()).toBeCloseTo(1000 - 23.5, 2)
  })

  it('for a row stored before fingerprints is answered with that row, whatever the body', async () => {
    const id = (await (
      await getDB()
    ).add('transactions', {
      ...entry({ client_key: OLD_KEY }),
      profile_id: 1,
      created_at: '2026-12-18T09:00:00.000Z',
      updated_at: '2026-12-18T09:00:00.000Z',
    })) as number

    const again = await transactionsCreate(
      entry({ client_key: OLD_KEY, amount: 32.5, amount_local: 32.5 })
    )

    expect(again.status).toBe(200)
    expect(((await again.json()) as { id: number }).id).toBe(id)
    expect(await rows()).toEqual([{ id, amount: 23.5 }])
  })

  // The send that stores answers 201 here (the Worker answers 200); the other is refused.
  it('twice at once with two bodies: one row, and the other send refused with its id', async () => {
    const answers = await Promise.all([
      transactionsCreate(entry()),
      transactionsCreate(entry({ amount: 32.5, amount_local: 32.5 })),
    ])

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 422])
    const stored = await rows()
    expect(stored).toHaveLength(1)
    const refused = (await answers.find((answer) => answer.status === 422)!.json()) as {
      code?: string
      id?: number
    }
    expect(refused.code).toBe(CLIENT_KEY_REUSED)
    expect(refused.id).toBe(stored[0].id)
  })
})
