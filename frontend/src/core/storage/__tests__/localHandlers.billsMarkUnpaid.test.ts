/**
 * Undo for Mark paid in local-first mode, beyond what the contract scenarios send to both runtimes
 * (shared/contract/scenarios/bills.ts): the paid date the bill had before the payment comes back,
 * and an expense the payment only took, rather than wrote, is left alone.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { billsMarkUnpaid, billsPayOrMarkPaid } from '../localHandlers.js'

let accountId: number

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'bills', 'transactions', 'accounts'] as const) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01' })
  accountId = (await db.add('accounts', {
    profile_id: 1,
    name: 'Current',
    type: 'giro',
    currency: 'EUR',
    balance: 500,
  })) as number
})

/** A monthly bill on the account, last paid on `lastPaid` (stored as an older version did too). */
async function seedBill(lastPaid: string | null, extra: Record<string, unknown> = {}) {
  return (await (
    await getDB()
  ).add('bills', {
    profile_id: 1,
    name: 'Broadband',
    amount: 30,
    frequency: 'monthly',
    due_date: '2026-01-05',
    account_id: accountId,
    is_active: 1,
    last_paid_date: lastPaid,
    last_paid: lastPaid,
    ...extra,
  })) as number
}

const balance = async () =>
  ((await (await getDB()).get('accounts', accountId)) as { balance: number }).balance

describe('undoing Mark paid in local-first mode', () => {
  it('puts back the paid date the bill had before the payment', async () => {
    const id = await seedBill('2025-11-05')
    const paid = await billsPayOrMarkPaid({ p1: String(id) })
    expect(paid.status).toBe(200)
    const { transactionId } = (await paid.json()) as { transactionId: number }
    expect(await balance()).toBe(470)

    const undone = await billsMarkUnpaid({ p1: String(id) }, { transactionId })
    expect(undone.status).toBe(200)
    expect(await undone.json()).toEqual({ ok: true, last_paid_date: '2025-11-05' })
    expect(await (await getDB()).get('bills', id)).toMatchObject({
      last_paid_date: '2025-11-05',
      last_paid: '2025-11-05',
      payment_transaction_id: null,
      payment_wrote_transaction: null,
      payment_previous_paid_date: null,
    })
    expect(await balance()).toBe(500)
    expect(await (await getDB()).getAll('transactions')).toEqual([])
  })

  it('leaves an expense the payment took rather than wrote', async () => {
    const db = await getDB()
    const taken = (await db.add('transactions', {
      profile_id: 1,
      description: 'BROADBAND CO 12345',
      amount: 30,
      type: 'expense',
      date: '2026-12-04',
      currency: 'EUR',
      amount_local: 30,
    } as never)) as number
    const id = await seedBill('2026-12-04', {
      payment_transaction_id: taken,
      payment_wrote_transaction: 0,
      payment_previous_paid_date: null,
    })

    const undone = await billsMarkUnpaid({ p1: String(id) }, {})
    expect(undone.status).toBe(200)
    expect(((await db.get('bills', id)) as { last_paid_date: unknown }).last_paid_date).toBeNull()
    expect(await db.getAll('transactions')).toHaveLength(1)
  })
})

describe('a local-first backup of a paid bill', () => {
  it("names the payment's expense under its restored id, and none the file lacks", async () => {
    const adapter = new IndexedDBAdapter()
    const id = await seedBill(null)
    const paid = (await (await billsPayOrMarkPaid({ p1: String(id) })).json()) as {
      transactionId: number
    }
    const file = await adapter.exportData()
    // The restore gives every row a new id: the stored expense moves, and the bill follows it.
    file.transactions = file.transactions?.map((t) => ({ ...t, id: (t.id as number) + 500 }))
    file.bills = file.bills?.map((b) => ({
      ...b,
      payment_transaction_id: paid.transactionId + 500,
    }))
    await adapter.importData(file)

    const db = await getDB()
    const [bill] = (await db.getAll('bills')) as { payment_transaction_id: number | null }[]
    const [expense] = (await db.getAll('transactions')) as { id: number }[]
    expect(bill!.payment_transaction_id).toBe(expense!.id)

    file.bills = file.bills?.map((b) => ({ ...b, payment_transaction_id: 99999 }))
    await adapter.importData(file)
    const [orphan] = (await db.getAll('bills')) as { payment_transaction_id: number | null }[]
    expect(orphan!.payment_transaction_id).toBeNull()
  })
})
