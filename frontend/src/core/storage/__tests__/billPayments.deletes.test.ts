/**
 * A bill's payment goes with the transaction that paid it, on every local path that deletes
 * transactions, and the bill reads unpaid at once, as the Worker's trigger takes the row with the
 * transaction (migration 0054). The contract scenarios reach the delete of one transaction
 * (shared/contract/scenarios/billPayments.ts); these are the deletes they do not reach. Invented
 * names and amounts only.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { isoDate } from '../../../utils/period'
import { getDB, IndexedDBAdapter } from '../idb.js'
import {
  billsCreate,
  billsList,
  billsPayOrMarkPaid,
  importLogsCreate,
  importLogsDelete,
} from '../localHandlers.js'

const adapter = new IndexedDBAdapter()

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Example', created_at: '2026-01-01' })
})

/** A monthly bill due today, so a charge from today is inside its window. */
async function bill(name: string): Promise<number> {
  const res = await billsCreate({
    name,
    amount: 9.99,
    due_date: isoDate(new Date()),
    frequency: 'monthly',
    autopay: false,
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: number }).id
}

/** An expense from today: the bank's charge for a bill. */
async function charge(description: string, extra: Record<string, unknown> = {}): Promise<number> {
  return (await (
    await getDB()
  ).add('transactions', {
    profile_id: 1,
    description,
    amount: 9.99,
    type: 'expense',
    account_id: null,
    date: isoDate(new Date()),
    currency: 'EUR',
    amount_local: 9.99,
    ...extra,
  } as never)) as number
}

async function link(billId: number, transactionId: number): Promise<void> {
  const res = await billsPayOrMarkPaid({ p1: String(billId) }, undefined, { transactionId })
  expect(res.status).toBe(200)
}

/** Each bill's paid flag as GET /api/bills answers it, and its stored paid date. */
async function bills(): Promise<Record<number, { paid: unknown; last_paid_date: unknown }>> {
  const rows = (await (await billsList()).json()) as Record<string, unknown>[]
  return Object.fromEntries(
    rows.map((b) => [b.id as number, { paid: b.paid, last_paid_date: b.last_paid_date }])
  )
}

const payments = async () => (await getDB()).getAll('bill_payments')

describe("a bill's payment goes with the transaction that paid it", () => {
  it('when a selection of rows is deleted', async () => {
    const streaming = await bill('Example Streaming')
    const music = await bill('Example Music')
    const first = await charge('EXAMPLE STREAMING 4411')
    const second = await charge('EXAMPLE MUSIC 2290')
    await link(streaming, first)
    await link(music, second)

    expect(await adapter.bulkDeleteTransactions([first])).toBe(1)

    expect(await bills()).toEqual({
      [streaming]: { paid: false, last_paid_date: null },
      [music]: { paid: true, last_paid_date: isoDate(new Date()) },
    })
    expect(await payments()).toEqual([
      expect.objectContaining({ bill_id: music, transaction_id: second }),
    ])
  })

  it('when every transaction is deleted, and a payment made outside the app stays', async () => {
    const streaming = await bill('Example Streaming')
    const music = await bill('Example Music')
    await link(streaming, await charge('EXAMPLE STREAMING 4411'))
    const outside = await billsPayOrMarkPaid({ p1: String(music) }, undefined, { kind: 'outside' })
    expect(outside.status).toBe(200)

    await adapter.deleteAllTransactions([1])

    expect(await bills()).toEqual({
      [streaming]: { paid: false, last_paid_date: null },
      [music]: { paid: true, last_paid_date: isoDate(new Date()) },
    })
    expect(await payments()).toEqual([
      expect.objectContaining({ bill_id: music, transaction_id: null, kind: 'outside' }),
    ])
  })

  it('when the import that brought the charge in is undone', async () => {
    const streaming = await bill('Example Streaming')
    const created = await importLogsCreate({
      import_id: 'example-import-1',
      file_name: 'example-statement.csv',
      row_count: 1,
      imported_count: 1,
    })
    expect(created.status).toBe(201)
    const logId = ((await created.json()) as { id: number }).id
    await link(streaming, await charge('EXAMPLE STREAMING 4411', { import_id: 'example-import-1' }))
    expect((await bills())[streaming]).toMatchObject({ paid: true })

    const undone = await importLogsDelete({ p1: String(logId) })
    expect(undone.status).toBe(200)
    expect(await undone.json()).toMatchObject({ deleted: 1 })

    expect(await bills()).toEqual({ [streaming]: { paid: false, last_paid_date: null } })
    expect(await payments()).toEqual([])
  })
})
