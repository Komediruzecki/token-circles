/**
 * Autopay records the payment in local-first mode (idb.ts checkBillPayments), beyond what the
 * contract scenarios (shared/contract/scenarios/billAutopay.ts) send to both runtimes: the cases
 * that hang on the calendar, run on a fixed clock. Invented names and amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { billsList, billsUpdate } from '../localHandlers.js'

let billId: number

async function setToday(day: string) {
  vi.setSystemTime(new Date(`${day}T12:00:00`))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  await setToday('2026-12-02')
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'bills',
    'bill_payments',
    'bill_match_decisions',
    'transactions',
    'accounts',
    'settings',
  ] as const) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01' })
  // Due on the 31st, so on 30 November in November, with autopay on and nothing recorded yet.
  billId = (await db.add('bills', {
    profile_id: 1,
    name: 'Example Storage',
    amount: 4.5,
    frequency: 'monthly',
    due_date: '2026-01-31',
    is_active: 1,
    autopay: 1,
    autopay_through: null,
    last_paid_date: null,
  })) as number
})

afterEach(() => {
  vi.useRealTimers()
})

const payments = async () => (await getDB()).getAll('bill_payments')
const expenses = async () => (await getDB()).getAll('transactions')
const read = async () => {
  const reply = await billsList()
  expect(reply.status).toBe(200)
  return (await reply.json()) as { id: number; paid: boolean }[]
}

describe('autopay in local-first mode, on the calendar', () => {
  it('a paused bill, resumed, records no date that passed while it was paused', async () => {
    const db = await getDB()
    // Autopay recorded up to 1 November; the bill was paused before 30 November came.
    await db.put('bills', {
      ...(await db.get('bills', billId)),
      is_active: 0,
      autopay_through: '2026-11-01',
    })
    const resumed = await billsUpdate({ p1: String(billId) }, { is_active: true })
    expect(resumed.status).toBe(200)
    await read()
    expect(await payments()).toEqual([])
    expect(await expenses()).toEqual([])
    expect((await db.get('bills', billId))?.autopay_through).toBe('2026-12-01')
  })

  it('a bill autopay has not started on starts from the day before its first read', async () => {
    // autopay_through null: kept from before autopay recorded payments, or restored from a Worker
    // backup of a bill that had autopay on before migration 0056.
    await read()
    expect(await payments()).toEqual([])
    expect(await expenses()).toEqual([])
    expect((await (await getDB()).get('bills', billId))?.autopay_through).toBe('2026-12-01')
  })

  it("records last month's date in the next month's first days", async () => {
    await getDB().then(async (db) =>
      db.put('bills', { ...(await db.get('bills', billId)), autopay_through: '2026-11-01' })
    )
    await read()
    expect(await payments()).toEqual([
      expect.objectContaining({ bill_id: billId, kind: 'autopay', occurrence: '2026-11-30' }),
    ])
    expect(await expenses()).toEqual([
      expect.objectContaining({ date: '2026-11-30', amount: 4.5, description: 'Example Storage' }),
    ])
  })

  it('a charge that takes the bill’s category from autopay has it as the person’s', async () => {
    const db = await getDB()
    await db.put('categories', { id: 8, profile_id: 1, name: 'Example Storage', type: 'expense' })
    await db.put('bills', {
      ...(await db.get('bills', billId)),
      category_id: 8,
      autopay_through: '2026-11-01',
    })
    await read()
    // The bank's charge with no category, and the app's filing a write left behind on it: the bill's
    // category is the same, and must not read as the app's choice.
    const charge = await db.add('transactions', {
      profile_id: 1,
      date: '2026-11-30',
      description: 'EXAMPLE STORAGE 77',
      amount: 4.5,
      amount_local: 4.5,
      type: 'expense',
      currency: 'EUR',
      category_id: null,
      filed_by: 'keyword',
      filed_category_id: 8,
      filed_at: '2026-12-01T09:00:00.000Z',
    })
    await read()
    expect(await payments()).toEqual([
      expect.objectContaining({ kind: 'matched', transaction_id: charge }),
    ])
    expect(await expenses()).toEqual([
      expect.objectContaining({
        id: charge,
        category_id: 8,
        filed_by: null,
        filed_category_id: null,
        filed_at: null,
      }),
    ])
  })

  it('works out who imports once per read, from imported rows only', async () => {
    const db = await getDB()
    await db.put('bills', {
      ...(await db.get('bills', billId)),
      autopay_through: '2026-11-01',
    })
    const looked = vi.spyOn(
      IndexedDBAdapter.prototype as unknown as { _importedDaysInTx: () => unknown },
      '_importedDaysInTx'
    )
    const indexes = vi.spyOn(IDBObjectStore.prototype, 'index')
    try {
      // Autopay records 30 November, so the read runs the matcher twice.
      await read()
      expect(await payments()).toHaveLength(1)
      expect(looked).toHaveBeenCalledTimes(1)
      // Not every transaction of the profile: the source records name the imported ones.
      const used = indexes.mock.contexts.map(
        (store, i) => `${(store as IDBObjectStore).name}.${indexes.mock.calls[i]![0]}`
      )
      expect(used).not.toContain('transactions.by_profile')
    } finally {
      looked.mockRestore()
      indexes.mockRestore()
    }
  })
})
