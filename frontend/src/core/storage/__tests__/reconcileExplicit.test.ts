/**
 * The reconciled mark in the local-first runtime, as the Worker sets it
 * (worker/test/reconcile-explicit.test.ts): the state the body sends, so a second send changes
 * nothing, and a flip only when no state is sent.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB } from '../idb.js'
import { routeApiRequest } from '../localApiRouter'

const ROW = 41

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('finance_had_profiles', '1')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  const db = await getDB()
  for (const store of ['profiles', 'transactions']) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Sample', created_at: '2026-01-01' })
  await db.add('transactions', {
    id: ROW,
    profile_id: 1,
    description: 'Sample corner shop',
    amount: 12.5,
    date: '2026-12-18',
    type: 'expense',
    currency: 'EUR',
    reconciled: 0,
    reconciled_at: null,
  })
})

const reconcile = (body?: unknown) =>
  routeApiRequest(`/api/transactions/${ROW}/reconcile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const stored = async () => {
  const row = (await (await getDB()).get('transactions', ROW)) as {
    reconciled: number
    reconciled_at: string | null
  }
  return { reconciled: row.reconciled, reconciled_at: row.reconciled_at }
}

describe('the reconciled mark, local-first', () => {
  it('stays set when the same request comes twice', async () => {
    expect((await reconcile({ reconciled: true })).status).toBe(200)
    const first = await stored()
    expect(first.reconciled).toBe(1)
    await reconcile({ reconciled: true })
    expect(await stored()).toEqual(first)
  })

  it('clears it when sent false, however often', async () => {
    await reconcile({ reconciled: true })
    await reconcile({ reconciled: false })
    await reconcile({ reconciled: false })
    expect(await stored()).toEqual({ reconciled: 0, reconciled_at: null })
  })

  it('flips it with no body', async () => {
    await reconcile()
    expect((await stored()).reconciled).toBe(1)
    await reconcile()
    expect((await stored()).reconciled).toBe(0)
  })
})
