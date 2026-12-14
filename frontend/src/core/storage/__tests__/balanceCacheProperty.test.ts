import { beforeEach, describe, expect, it } from 'vitest'
import { anchorsByAccount } from '../../../../../shared/balanceAnchors'
import { ANCHORS_STORE, localComputedBalance } from '../anchorStore'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { routeApiRequest } from '../localApiRouter.js'
import type { AnchorLike } from '../../../../../shared/balanceAnchors'

// The stored balance stays equal to the balance anchors and rows give (shared/balanceAnchors.ts),
// whatever order rows are written in: random creates, edits, deletes and bulk changes through the
// local router, some dated on or before an anchor and some after it, some transfers arriving on a
// later day. The Worker's twin is worker/test/balance-cache-property.test.ts. Invented accounts,
// dates and amounts only.

const EVERYDAY = 1
const SAVINGS = 2
const CASH = 3
const ACCOUNTS = [EVERYDAY, SAVINGS, CASH]
const DAYS = [
  '2026-10-01',
  '2026-10-13',
  '2026-10-14',
  '2026-10-15',
  '2026-11-20',
  '2026-11-30',
  '2026-12-01',
  '2026-12-10',
]
const OPERATIONS = ['create', 'create', 'edit', 'edit', 'delete', 'bulk-delete', 'bulk-type']

/** A small seeded generator, so a failure replays. */
function generator(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    amount: () => Math.round((1 + next() * 400) * 100) / 100,
    chance: (p: number) => next() < p,
  }
}

function call(method: string, path: string, body?: unknown): Promise<Response> {
  return routeApiRequest(`http://localhost${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function rows(): Promise<Array<Record<string, any>>> {
  return (await (await getDB()).getAll('transactions')) as Array<Record<string, any>>
}

async function expectCacheEqualsComputed(step: string): Promise<void> {
  const db = await getDB()
  const accounts = (await db.getAll('accounts')) as Array<Record<string, any>>
  const anchors = anchorsByAccount((await db.getAll(ANCHORS_STORE)) as AnchorLike[])
  const all = (await rows()) as never[]
  for (const account of accounts) {
    const expected = localComputedBalance(account as never, anchors.get(account.id) ?? [], all)
    expect(account.balance, `${step}: account ${account.id}`).toBeCloseTo(expected, 2)
  }
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'categories', 'accounts', ANCHORS_STORE]) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Cache', created_at: '2026-01-01' })
  const account = (id: number, name: string, balance: number) =>
    db.add('accounts', {
      id,
      profile_id: 1,
      name,
      type: 'giro',
      currency: 'EUR',
      balance,
      starting_balance: balance,
      drift_tolerance: null,
      drift_check: 1,
    })
  await account(EVERYDAY, 'Everyday', 1250)
  await account(SAVINGS, 'Savings', 500)
  await account(CASH, 'Cash', 50)
  const anchor = (accountId: number, day: string, balance: number) =>
    db.add(ANCHORS_STORE, {
      profile_id: 1,
      account_id: accountId,
      as_of_date: day,
      balance,
      currency: 'EUR',
      source: 'you',
      holds: null,
      note: '',
      drift_at_save: null,
      accepted_at: null,
      created_at: '2026-12-01T09:00:00.000Z',
      updated_at: '2026-12-01T09:00:00.000Z',
    })
  await anchor(EVERYDAY, '2026-10-14', 1300)
  await anchor(SAVINGS, '2026-11-30', 480)
  // Transfers that left on one day and arrived on the next, across Savings' anchor.
  for (const [amount, date, transferDate] of [
    [100, '2026-11-30', '2026-12-01'],
    [40, '2026-11-29', '2026-11-30'],
  ] as const) {
    await db.add('transactions', {
      profile_id: 1,
      description: 'Move to savings',
      type: 'transfer',
      amount,
      amount_local: amount,
      currency: 'EUR',
      date,
      transfer_date: transferDate,
      account_id: EVERYDAY,
      transfer_account_id: SAVINGS,
      created_at: '2026-12-01T09:00:00.000Z',
      updated_at: '2026-12-01T09:00:00.000Z',
    })
  }
  await new IndexedDBAdapter().recomputeBalances(1)
})

describe('the stored balance after random writes (local-first)', () => {
  it.each([[11], [29], [47]])(
    'equals the computed one after every write (seed %i)',
    async (seed) => {
      const random = generator(seed)
      await expectCacheEqualsComputed('start')
      for (let step = 0; step < 40; step++) {
        const existing = await rows()
        const op = existing.length === 0 ? 'create' : random.pick(OPERATIONS)
        let res: Response
        if (op === 'create') {
          const transfer = random.chance(0.3)
          const from = random.pick(ACCOUNTS)
          const to = random.pick(ACCOUNTS.filter((a) => a !== from))
          res = await call('POST', '/api/transactions', {
            description: 'Example row',
            amount: random.amount(),
            date: random.pick(DAYS),
            type: transfer ? 'transfer' : random.pick(['expense', 'income']),
            account_id: from,
            ...(transfer ? { transfer_account_id: to } : {}),
          })
        } else if (op === 'edit') {
          const row = random.pick(existing)
          const change = random.pick(['amount', 'date', 'type', 'account'] as const)
          const body: Record<string, unknown> =
            change === 'amount'
              ? { amount: random.amount() }
              : change === 'date'
                ? { date: random.pick(DAYS) }
                : change === 'type' && row.type !== 'transfer'
                  ? { type: row.type === 'income' ? 'expense' : 'income' }
                  : {
                      account_id: random.pick(
                        ACCOUNTS.filter(
                          (a) => a !== row.account_id && a !== row.transfer_account_id
                        )
                      ),
                    }
          res = await call('PUT', `/api/transactions/${row.id}`, body)
        } else if (op === 'delete') {
          res = await call('DELETE', `/api/transactions/${random.pick(existing).id}`)
        } else if (op === 'bulk-delete') {
          const ids = [random.pick(existing).id, random.pick(existing).id]
          res = await call('PUT', '/api/transactions/bulk', { ids, action: 'delete' })
        } else {
          const plain = existing.filter((row) => row.type !== 'transfer')
          if (plain.length === 0) continue
          const ids = [random.pick(plain).id, random.pick(plain).id]
          res = await call('PUT', '/api/transactions/bulk', {
            ids,
            data: { type: random.pick(['expense', 'income']) },
          })
        }
        // A refusal (an edit the rules turn down) writes nothing; either way the balance holds.
        expect([200, 201, 400], `${op} at step ${step}`).toContain(res.status)
        await expectCacheEqualsComputed(`${op} at step ${step}`)
      }
    }
  )
})
