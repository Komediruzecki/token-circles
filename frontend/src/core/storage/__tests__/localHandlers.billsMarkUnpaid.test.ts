/**
 * Undo for Mark paid in local-first mode, beyond what the contract scenarios send to both runtimes
 * (shared/contract/scenarios/bills.ts and billPayments.ts): the paid date the bill had before the
 * payment comes back, an expense the payment only linked is left alone, and a backup carries the
 * payments, or makes them from an older file's payment fields.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { billsMarkUnpaid, billsPayOrMarkPaid } from '../localHandlers.js'

let accountId: number

beforeEach(async () => {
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

/** A payment row as the store keeps it. */
async function seedPayment(row: Record<string, unknown>) {
  return (await (
    await getDB()
  ).add('bill_payments', {
    profile_id: 1,
    amount: 30,
    created_at: '2026-01-01T00:00:00.000Z',
    ...row,
  })) as number
}

describe('undoing Mark paid in local-first mode', () => {
  it('puts back the paid date the bill had before the payment', async () => {
    const id = await seedBill('2025-11-05')
    await seedPayment({
      bill_id: id,
      occurrence: '2025-11-05',
      transaction_id: null,
      kind: 'outside',
      paid_date: '2025-11-05',
    })
    const paid = await billsPayOrMarkPaid({ p1: String(id) })
    expect(paid.status).toBe(200)
    const { paymentId } = (await paid.json()) as { paymentId: number }
    expect(await balance()).toBe(470)

    const undone = await billsMarkUnpaid({ p1: String(id) }, { paymentId })
    expect(undone.status).toBe(200)
    expect(await undone.json()).toEqual({ ok: true, last_paid_date: '2025-11-05' })
    expect(await (await getDB()).get('bills', id)).toMatchObject({
      last_paid_date: '2025-11-05',
      last_paid: '2025-11-05',
    })
    expect(await balance()).toBe(500)
    expect(await (await getDB()).getAll('transactions')).toEqual([])
    expect(await (await getDB()).getAll('bill_payments')).toEqual([
      expect.objectContaining({ bill_id: id, occurrence: '2025-11-05', kind: 'outside' }),
    ])
  })

  it('leaves an expense the payment linked rather than wrote', async () => {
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
    const id = await seedBill('2026-12-04')
    await seedPayment({
      bill_id: id,
      occurrence: '2026-12-05',
      transaction_id: taken,
      kind: 'confirmed',
      paid_date: '2026-12-04',
    })

    const undone = await billsMarkUnpaid({ p1: String(id) }, {})
    expect(undone.status).toBe(200)
    expect(((await db.get('bills', id)) as { last_paid_date: unknown }).last_paid_date).toBeNull()
    expect(await db.getAll('transactions')).toHaveLength(1)
    expect(await db.getAll('bill_payments')).toEqual([])
  })
})

describe('a local-first backup of a paid bill', () => {
  it("restores its payment naming the expense under the expense's restored id", async () => {
    const adapter = new IndexedDBAdapter()
    const id = await seedBill(null)
    const paid = (await (await billsPayOrMarkPaid({ p1: String(id) })).json()) as {
      transactionId: number
    }
    const file = await adapter.exportData()
    expect(file.billPayments).toEqual([
      expect.objectContaining({
        bill_id: id,
        transaction_id: paid.transactionId,
        kind: 'recorded',
      }),
    ])
    // The restore gives every row a new id: the stored expense moves, and the payment follows it.
    file.transactions = file.transactions?.map((t) => ({ ...t, id: (t.id as number) + 500 }))
    file.billPayments = file.billPayments?.map((p) => ({
      ...p,
      transaction_id: paid.transactionId + 500,
    }))
    await adapter.importData(file)

    const db = await getDB()
    const [payment, ...others] = (await db.getAll('bill_payments')) as Record<string, unknown>[]
    const [expense] = (await db.getAll('transactions')) as { id: number }[]
    expect(others).toEqual([])
    expect(payment).toMatchObject({ bill_id: id, transaction_id: expense!.id, kind: 'recorded' })
  })

  it("gives an older file's paid bill the rows its payment fields describe, and clears them", async () => {
    const adapter = new IndexedDBAdapter()
    const db = await getDB()
    const expense = (await db.add('transactions', {
      profile_id: 1,
      description: 'Broadband',
      amount: 30,
      type: 'expense',
      account_id: accountId,
      date: '2026-11-05',
      currency: 'EUR',
      amount_local: 30,
    } as never)) as number
    const id = await seedBill('2026-11-05', {
      payment_transaction_id: expense,
      payment_wrote_transaction: 1,
      payment_previous_paid_date: '2026-10-05',
    })
    const file = await adapter.exportData()
    // A file made before bill payments carries no payment rows.
    delete file.billPayments
    await adapter.importData(file)

    // The restore gives the profile a new id; the bill and its expense keep theirs.
    const profile = Number(localStorage.getItem('currentProfileId'))
    const rows = (await db.getAll('bill_payments')) as Record<string, unknown>[]
    expect(rows.map(({ id: _id, created_at: _at, ...row }) => row)).toEqual([
      {
        profile_id: profile,
        bill_id: id,
        occurrence: '2026-11-05',
        transaction_id: expense,
        kind: 'recorded',
        amount: 30,
        paid_date: '2026-11-05',
      },
      {
        profile_id: profile,
        bill_id: id,
        occurrence: '2026-10-05',
        transaction_id: null,
        kind: 'outside',
        amount: 30,
        paid_date: '2026-10-05',
      },
    ])
    expect(await db.get('bills', id)).toMatchObject({
      last_paid_date: '2026-11-05',
      payment_transaction_id: null,
      payment_wrote_transaction: null,
      payment_previous_paid_date: null,
    })
  })
})
