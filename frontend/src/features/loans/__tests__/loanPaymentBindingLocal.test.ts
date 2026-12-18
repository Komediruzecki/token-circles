/**
 * Binding a loan payment (loanPaymentBinding.ts) against the real local-first router on
 * fake-indexeddb: the bills, links and Mark paid answers are the runtime's own, not a mock's.
 * Invented names and amounts. Today is 18 December 2026.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPost } from '../../../core/api'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { bindLoanPayment, bulkCharges } from '../loanPaymentBinding'

const PROFILE = { profileId: 1 }

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 18, 12))
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
})

afterEach(() => {
  vi.useRealTimers()
})

type Tx = { id: number; type: string; date: string; amount: number; profile_id: number }

async function loan(name: string): Promise<{ id: number; name: string; profile_id: number }> {
  const added = await apiPost<{ id: number }>(
    '/api/loans',
    { name, principal: 30000, interest_rate: 5.1, term_months: 60, start_date: '2026-01-10' },
    PROFILE
  )
  return { id: added.id, name, profile_id: 1 }
}

async function charge(date: string, amount = 640): Promise<Tx> {
  const added = await apiPost<{ id: number }>(
    '/api/transactions',
    { description: 'NORTHWIND BANK LOAN 0091', amount, type: 'expense', date },
    PROFILE
  )
  return { id: added.id, type: 'expense', date, amount, profile_id: 1 }
}

async function bill(fields: Record<string, unknown> = {}): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/bills',
    {
      name: 'Northwind Bank',
      amount: 640,
      dueDate: '2026-01-10',
      day_of_month: 10,
      frequency: 'monthly',
      type: 'bill',
      ...fields,
    },
    PROFILE
  )
  return added.id
}

const markPaid = (billId: number, tx: Tx) =>
  apiPost(`/api/bills/${String(billId)}/mark-paid`, { transactionId: tx.id }, PROFILE)

const billsNow = async () =>
  apiGet<Array<{ id: number; name: string; loan_id: number | null }>>(
    '/api/bills',
    'active',
    PROFILE
  )

const paymentsOf = async (billId: number) =>
  (
    await apiGet<{ payments: Array<{ transaction_id: number | null; kind: string }> }>(
      `/api/bills/${String(billId)}/payments`,
      'active',
      PROFILE
    )
  ).payments

describe('a year of charges, eleven on a bill and December waiting to be checked', () => {
  it('converts that bill and links December to it, with no second bill', async () => {
    const car = await loan('Car loan')
    const northwind = await bill()
    const year: Tx[] = []
    for (let m = 1; m <= 12; m++) {
      year.push(await charge(`2026-${String(m).padStart(2, '0')}-10`, m === 12 ? 680 : 640))
    }
    for (const tx of year.slice(0, 11)) await markPaid(northwind, tx)

    const picked = bulkCharges(year)!
    const result = await bindLoanPayment({
      loan: car,
      charge: picked.charge,
      others: picked.others,
    })

    expect(result.billId).toBe(northwind)
    const bills = await billsNow()
    expect(bills.map((b) => [b.name, b.loan_id])).toEqual([['Northwind Bank', car.id]])
    expect(
      (await paymentsOf(northwind)).map((p) => p.transaction_id).sort((a, b) => a! - b!)
    ).toEqual(year.map((t) => t.id))
  })
})

describe('two loans paid to one payee', () => {
  it("never turns one loan's bill into the other's", async () => {
    const car = await loan('Car loan')
    const home = await loan('Home loan')
    const carBill = await bill({ name: 'Car loan', loan_id: car.id })
    const tx = await charge('2026-12-10')
    await markPaid(carBill, tx)

    await expect(bindLoanPayment({ loan: home, charge: tx })).rejects.toThrow(
      'These payments pay the bill for "Car loan".'
    )
    const bills = await billsNow()
    expect(bills.map((b) => [b.name, b.loan_id])).toEqual([['Car loan', car.id]])
  })

  it("links a charge to the loan's own bill without rolling its amount back", async () => {
    const car = await loan('Car loan')
    const carBill = await bill({ name: 'Car loan', loan_id: car.id, amount: 660 })
    const older = await charge('2026-11-10', 640)
    await bindLoanPayment({ loan: car, charge: older })
    const stored = await apiGet<{ amount: number }>(
      `/api/bills/${String(carBill)}`,
      'active',
      PROFILE
    )
    expect(stored.amount).toBe(660)
    expect((await paymentsOf(carBill)).map((p) => p.transaction_id)).toEqual([older.id])
  })
})

describe('a date paid before the bank charge is bound', () => {
  // The bill's name shares no word with the bank's text, so the matcher leaves the charge alone.
  it("lets the bank's charge take the place of a payment made outside the app", async () => {
    const car = await loan('Car loan')
    const carBill = await bill({ name: 'Car finance', loan_id: car.id, dueDate: '2026-12-10' })
    await apiPost(`/api/bills/${String(carBill)}/mark-paid`, { kind: 'outside' }, PROFILE)
    const tx = await charge('2026-12-10')

    const result = await bindLoanPayment({ loan: car, charge: tx })
    expect(result).toMatchObject({ linked: 1, leftOut: 0, toCheck: 0 })
    expect((await paymentsOf(carBill)).map((p) => [p.kind, p.transaction_id])).toEqual([
      ['confirmed', tx.id],
    ])
  })

  it('leaves a date where Mark paid wrote the expense to Payments to check', async () => {
    const car = await loan('Car loan')
    const carBill = await bill({ name: 'Car finance', loan_id: car.id, dueDate: '2026-12-10' })
    await apiPost(`/api/bills/${String(carBill)}/mark-paid`, {}, PROFILE)
    const tx = await charge('2026-12-10')

    const result = await bindLoanPayment({ loan: car, charge: tx })
    expect(result).toMatchObject({ linked: 0, leftOut: 0, toCheck: 1 })
    expect((await paymentsOf(carBill)).map((p) => p.kind)).toEqual(['recorded'])
  })
})
