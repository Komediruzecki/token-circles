/**
 * "This is a loan payment" for a loan with a history (loanPaymentLater.ts), against the real
 * local-first router on fake-indexeddb: an older month goes to the loan itself, never to a bill
 * that would start years late; anything that is no month's payment is asked about; the newest
 * month still gets the loan its bill. Invented names and amounts. Today is 18 December 2026.
 */
import { createEffect, createRoot, on } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../core/api'
import { apiDelete, apiGet, apiPost, apiPut } from '../../../core/api'
import { ApiError } from '../../../core/apiError'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, entityVersion } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import * as historyApi from '../loanHistoryApi'
import { readHistory, takeBackRun } from '../loanHistoryApi'
import { chargeOfTransaction } from '../loanPaymentCharges'
import { chargesSource } from '../loanPaymentLater'
import type { BindResult, PickedLoan } from '../loanPaymentBinding'
import type { PaymentCharge } from '../loanPaymentCharges'
import type { PaymentAnswer, PaymentQuestion } from '../loanPaymentLater'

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
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** 500.00 on the 10th for five years, from January 2025: 24 due by today. */
const DUE = Array.from(
  { length: 24 },
  (_, m) => `${m < 12 ? '2025' : '2026'}-${String((m % 12) + 1).padStart(2, '0')}-10`
)

async function loan(name = 'Sample home loan', start_date = DUE[0]!): Promise<PickedLoan> {
  const added = await apiPost<{ id: number }>(
    '/api/loans',
    { name, principal: 30000, interest_rate: 0, term_months: 60, start_date },
    PROFILE
  )
  return { id: added.id, name, profile_id: 1 }
}

async function charge(date: string, amount = 500, description = 'Sample bank transfer') {
  const added = await apiPost<{ id: number }>(
    '/api/transactions',
    { description, amount, type: 'expense', date },
    PROFILE
  )
  return { id: added.id, date, amount, profile_id: 1, description } satisfies PaymentCharge
}

/** Links the due dates of `loan` on the loan itself, as the review does; all but `open`. */
const review = (of: PickedLoan, open: readonly string[] = []) =>
  linkOnLoan(
    of,
    DUE.filter((due) => !open.includes(due))
  )

/** Links a payment of its own for each of `dates` on the loan itself. */
async function linkOnLoan(of: PickedLoan, dates: readonly string[]) {
  const links = []
  for (const due_date of dates) {
    const paid = await charge(due_date, 500, 'NORTHWIND BANK LOAN 0091')
    links.push({ transaction_id: paid.id, due_date, amount: 500, found_by: 'matcher' })
  }
  await apiPost(`/api/loans/${String(of.id)}/payments`, { links }, PROFILE)
}

/** A bill of its own that `one` pays, which names no loan. */
async function plainBill(one: PaymentCharge, name = 'Northwind Bank'): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/bills',
    {
      name,
      amount: one.amount,
      dueDate: one.date,
      day_of_month: Number(one.date.slice(8, 10)),
      frequency: 'monthly',
      type: 'bill',
    },
    PROFILE
  )
  await apiPost(`/api/bills/${String(added.id)}/mark-paid`, { transactionId: one.id }, PROFILE)
  return added.id
}

const bills = () =>
  apiGet<{ id: number; name: string; loan_id: number | null }[]>('/api/bills', 'active', PROFILE)

async function bill(of: PickedLoan, dueDate: string, frequency = 'monthly'): Promise<number> {
  const added = await apiPost<{ id: number }>(
    '/api/bills',
    {
      name: of.name,
      amount: 500,
      dueDate,
      day_of_month: 10,
      frequency,
      type: 'bill',
      loan_id: of.id,
    },
    PROFILE
  )
  return added.id
}

/** What stands on the loan for transaction `id`. */
async function linkOf(of: PickedLoan, id: number) {
  const rows = (await readHistory(of)).linked.filter((l) => l.transaction_id === id)
  return rows.map((l) => [l.source, l.role, l.stored_due_date, l.amount])
}

const isQuestion = (r: BindResult | PaymentQuestion): r is PaymentQuestion => 'ask' in r

async function press(of: PickedLoan, charges: PaymentCharge[], answer?: PaymentAnswer) {
  const picked = charges.at(-1)!
  return chargesSource(picked, charges.slice(0, -1)).bind(of, answer)
}

/** The press, which must link at once. */
async function linked(of: PickedLoan, charges: PaymentCharge[], answer?: PaymentAnswer) {
  const result = await press(of, charges, answer)
  if (isQuestion(result)) throw new Error(`asked: ${JSON.stringify(result.ask)}`)
  return result
}

/** The press, which must ask. */
async function asked(of: PickedLoan, one: PaymentCharge) {
  const result = await press(of, [one])
  if (!isQuestion(result)) throw new Error(`linked: ${JSON.stringify(result)}`)
  return result.ask
}

describe('one payment for a loan whose months are linked', () => {
  it('goes to its month on the loan itself, and adds no bill', async () => {
    const home = await loan()
    await review(home, ['2025-03-10'])
    const one = await charge('2025-03-12')

    const result = await linked(home, [one])
    expect(result).toMatchObject({ billId: null, linked: 1, leftOut: 0, toCheck: 0, early: 0 })
    expect(result.as).toEqual({ role: 'installment', due_date: '2025-03-10' })
    expect(await linkOf(home, one.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await bills()).toEqual([])

    // Undo takes that one back.
    await takeBackRun(home, result.runId!)
    expect(await linkOf(home, one.id)).toEqual([])
  })

  it('asks what a fee was, writes nothing until the answer, and links it as one', async () => {
    const home = await loan()
    await review(home)
    const fee = await charge('2025-06-17', 15, 'Sample statement fee')

    const ask = await asked(home, fee)
    expect(ask.dues.map((d) => [d.due_date, d.paid?.on])).toEqual([
      ['2025-06-10', '2025-06-10'],
      ['2025-07-10', '2025-07-10'],
    ])
    expect(await linkOf(home, fee.id)).toEqual([])
    expect(await bills()).toEqual([])

    const result = await linked(home, [fee], { role: 'fee' })
    expect(result.as).toEqual({ role: 'fee', due_date: '2025-06-17' })
    expect(await linkOf(home, fee.id)).toEqual([['loan', 'fee', '2025-06-17', 15]])
    expect(await bills()).toEqual([])
  })

  it('links a second payment for a month as part of it, in the month picked', async () => {
    const home = await loan()
    await review(home)
    const late = await charge('2025-06-20', 400)
    expect((await asked(home, late)).dues[0]!.due_date).toBe('2025-06-10')
    await linked(home, [late], { role: 'installment', due_date: '2025-07-10' })
    expect(await linkOf(home, late.id)).toEqual([['loan', 'installment', '2025-07-10', 400]])
    expect(await bills()).toEqual([])
  })

  it('links a second payment for the newest month as part of it too, and adds no bill', async () => {
    const home = await loan()
    await review(home)
    const second = await charge('2026-12-14', 400)
    expect((await asked(home, second)).dues[0]!.due_date).toBe('2026-12-10')
    const result = await linked(home, [second], { role: 'installment', due_date: '2026-12-10' })
    expect(result.show).toEqual({ run: result.runId })
    expect(await linkOf(home, second.id)).toEqual([['loan', 'installment', '2026-12-10', 400]])
    expect(await bills()).toEqual([])
  })

  it('goes to the loan itself when it is newer than those, yet long ago', async () => {
    const home = await loan()
    await linkOnLoan(home, DUE.slice(0, 3))
    const one = await charge('2025-06-11')
    expect(await linked(home, [one])).toMatchObject({ billId: null, linked: 1 })
    expect(await linkOf(home, one.id)).toEqual([['loan', 'installment', '2025-06-10', 500]])
    expect(await bills()).toEqual([])
  })

  it('takes one the person had said is not this loan', async () => {
    const home = await loan()
    await review(home, ['2025-03-10'])
    const one = await charge('2025-03-12')
    await apiPost(
      `/api/loans/${String(home.id)}/not-this-loan`,
      { transaction_ids: [one.id] },
      PROFILE
    )
    await linked(home, [one])
    expect(await linkOf(home, one.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
  })

  it('says one is linked already, and writes nothing', async () => {
    const home = await loan()
    await review(home, ['2025-03-10'])
    const one = await charge('2025-03-12')
    await linked(home, [one])
    expect(await linked(home, [one])).toMatchObject({
      billId: null,
      linked: 0,
      already: true,
      show: { charge: one.id },
    })
    expect(await linkOf(home, one.id)).toHaveLength(1)
    expect(await bills()).toEqual([])
  })

  it("says why another loan's payment can't be linked", async () => {
    const home = await loan()
    const other = await loan('Sample boat loan')
    await review(home, ['2025-03-10', '2025-04-10'])
    await review(other)
    const [theirs] = (await readHistory(other)).linked
    const one = { id: theirs!.transaction_id!, date: '2025-03-12', amount: 500, profile_id: 1 }
    await expect(press(home, [one])).rejects.toThrow(
      'It\'s linked to "Sample boat loan" already. Take it back there first.'
    )
  })

  it('still gets the loan its bill from the newest month', async () => {
    const home = await loan()
    await review(home, ['2026-12-10'])
    const newest = await charge('2026-12-12')
    const result = await linked(home, [newest])
    expect(result.linked).toBe(1)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
    expect((await linkOf(home, newest.id)).map(([source]) => source)).toEqual(['bill'])
  })

  it('gets it from the next month, paid a few days early', async () => {
    vi.setSystemTime(new Date(2027, 0, 4, 12))
    const home = await loan()
    await review(home)
    const early = await charge('2027-01-04')
    const result = await linked(home, [early])
    expect(result.linked).toBe(1)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('goes to the month the person names, though another is nearer', async () => {
    const home = await loan()
    await review(home)
    const early = await charge('2026-12-18')
    // 23 days before the next due date, and December is paid.
    expect((await asked(home, early)).dues.map((d) => [d.due_date, d.paid?.on])).toEqual([
      ['2026-12-10', '2026-12-10'],
      ['2027-01-10', undefined],
    ])
    await linked(home, [early], { role: 'installment', due_date: '2027-01-10' })
    expect(await linkOf(home, early.id)).toEqual([['loan', 'installment', '2027-01-10', 500]])
    expect(await bills()).toEqual([])
  })
})

describe('one payment for a loan nothing is linked to', () => {
  it('goes to its month on the loan itself when it is old, and adds no bill', async () => {
    const home = await loan()
    const one = await charge('2025-03-12')
    const result = await linked(home, [one])
    expect(result).toMatchObject({ billId: null, linked: 1 })
    expect(result.as).toEqual({ role: 'installment', due_date: '2025-03-10' })
    expect(await linkOf(home, one.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    // A bill from March 2025 would have 20 months nobody paid.
    expect(await bills()).toEqual([])
  })

  it('gets it its bill when it is of the last two months', async () => {
    const home = await loan()
    const one = await charge('2026-11-11')
    const result = await linked(home, [one])
    expect(result).toMatchObject({ linked: 1, show: { charge: one.id } })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('is asked about when the plan starts after it, and goes to the month picked', async () => {
    const home = await loan('Sample home loan', '2026-12-10')
    const one = await charge('2024-05-12')
    const ask = await asked(home, one)
    expect(ask).toEqual({
      dues: [
        { due_date: '2024-05-10', paid: null },
        { due_date: '2024-06-10', paid: null },
      ],
      before: true,
    })
    await linked(home, [one], { role: 'installment', due_date: '2024-05-10' })
    expect(await linkOf(home, one.id)).toEqual([['loan', 'installment', '2024-05-10', 500]])
    expect(await bills()).toEqual([])
  })

  it('starts the bill of a loan with nothing due yet', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const one = await charge('2026-12-14')
    const result = await linked(home, [one])
    expect(result.linked).toBe(1)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('asks about an old one, or a fee, while nothing is due yet, and adds no bill', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const old = await charge('2024-12-14')
    expect(await asked(home, old)).toEqual({
      dues: [
        { due_date: '2024-12-10', paid: null },
        { due_date: '2025-01-10', paid: null },
      ],
      before: true,
    })
    await asked(home, await charge('2026-12-14', 15, 'Sample statement fee'))
    await linked(home, [old], { role: 'installment' })
    expect(await linkOf(home, old.id)).toEqual([['loan', 'installment', '2024-12-10', 500]])
    expect(await bills()).toEqual([])
  })

  it("offers Show for a month on the schedule only: the bill's first can be before it", async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const early = await charge('2026-12-14')
    expect((await linked(home, [early])).show).toBeUndefined()
    const again = await linked(home, [early])
    expect(again.already).toBe(true)
    expect(again.show).toBeUndefined()
    const next = await charge('2027-01-08')
    vi.setSystemTime(new Date(2027, 0, 12, 12))
    expect((await linked(home, [next])).show).toEqual({ charge: next.id })
    expect((await linked(home, [next])).show).toEqual({ charge: next.id })
  })

  it('adds no bill once the plan has ended, and asks about a payment after its end', async () => {
    const home = await loan('Sample home loan', '2021-12-10')
    const last = await charge('2026-11-10')
    expect(await linked(home, [last])).toMatchObject({ billId: null, linked: 1 })
    expect(await linkOf(home, last.id)).toEqual([['loan', 'installment', '2026-11-10', 500]])
    const after = await charge('2026-12-10')
    expect((await asked(home, after)).dues[0]).toEqual({ due_date: '2026-12-10', paid: null })
    await linked(home, [after], { role: 'installment', due_date: '2026-12-10' })
    expect(await bills()).toEqual([])
  })

  it('starts it for the loan just added from the payment too', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const result = await linked(home, [await charge('2026-12-14')], { role: 'installment' })
    expect(result.linked).toBe(1)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('binds a monthly payment as before', async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    const result = await linked(home, [one])
    expect(result).toMatchObject({ linked: 1, leftOut: 0 })
    expect((await bills()).map((b) => b.loan_id)).toEqual([home.id])
  })

  it('asks what a fee was, and adds no monthly bill for it', async () => {
    const home = await loan()
    const fee = await charge('2026-12-10', 15, 'Sample statement fee')
    await asked(home, fee)
    await linked(home, [fee], { role: 'fee' })
    expect(await linkOf(home, fee.id)).toEqual([['loan', 'fee', '2026-12-10', 15]])
    expect(await bills()).toEqual([])
  })

  it('binds one of an odd amount once the person says it is the month', async () => {
    const home = await loan()
    const odd = await charge('2026-12-10', 1200)
    await asked(home, odd)
    const result = await linked(home, [odd], { role: 'installment', due_date: '2026-12-10' })
    expect(result.linked).toBe(1)
    expect(await bills()).toHaveLength(1)
  })

  it('binds one a plain bill has by making that bill the loan payment', async () => {
    const home = await loan()
    const one = await charge('2026-12-10', 700)
    const plain = await plainBill(one)
    const result = await linked(home, [one])
    expect(result.billId).toBe(plain)
    expect((await bills()).map((b) => b.loan_id)).toEqual([home.id])
  })

  it('leaves a plain bill that has a fee or an extra payment as it is, and says so', async () => {
    const home = await loan()
    const fee = await charge('2024-02-17', 15, 'Sample account fee')
    const plain = await plainBill(fee, 'Account fee')
    await expect(press(home, [fee])).rejects.toThrow('That transaction already pays a bill.')
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[plain, null]])
  })

  it('asks what an extra payment was, also in a month nothing pays', async () => {
    const home = await loan()
    const extra = await charge('2025-03-10', 700)
    expect((await asked(home, extra)).dues[0]).toEqual({ due_date: '2025-03-10', paid: null })
  })

  it('reads a kuna payment in euros', async () => {
    const home = await loan()
    const tx = { type: 'expense', profile_id: 1, currency: 'HRK', amount_local: 3767.25 }
    const base = await charge('2025-03-10', 3767.25)
    const kuna = chargeOfTransaction({ ...tx, id: base.id, date: '2025-03-10', amount: 3767.25 })!
    const result = await linked(home, [kuna])
    expect(result.as).toEqual({ role: 'installment', due_date: '2025-03-10' })
    const small = chargeOfTransaction({ ...tx, id: 999, date: '2025-04-10', amount: 500 })!
    expect(small.counts).toBeCloseTo(66.36, 5)
    await asked(home, small)
  })

  it('takes a new loan at the word of the payment it was added from', async () => {
    const home = await loan()
    const odd = await charge('2026-12-10', 1200)
    const result = await linked(home, [odd], { role: 'installment' })
    expect(result.linked).toBe(1)
    expect(await bills()).toHaveLength(1)
  })
})

describe('one payment for a loan with its bill', () => {
  it('goes to the bill for its open date, also when newer months stand on the loan', async () => {
    const home = await loan()
    const own = await bill(home, '2026-01-10')
    await linkOnLoan(home, ['2026-08-10'])
    const one = await charge('2026-05-12')
    expect(await linked(home, [one])).toMatchObject({ billId: own, linked: 1 })
    expect((await linkOf(home, one.id)).map(([source]) => source)).toEqual(['bill'])
  })

  it('is asked about when the loan itself has the month, which the bill still has open', async () => {
    const home = await loan()
    await bill(home, '2026-01-10')
    await linkOnLoan(home, ['2026-05-10'])
    const second = await charge('2026-05-12')
    expect((await asked(home, second)).dues[0]).toEqual({
      due_date: '2026-05-10',
      paid: { on: '2026-05-10', by: 'loan' },
    })
    expect(await linkOf(home, second.id)).toEqual([])
  })

  it('is asked about when it is a fee, and the bill keeps its date open', async () => {
    const home = await loan()
    const own = await bill(home, '2026-12-10')
    const fee = await charge('2026-12-10', 15, 'Sample statement fee')
    expect((await asked(home, fee)).dues[0]).toEqual({ due_date: '2026-12-10', paid: null })
    const on = await apiGet<{ payments: unknown[] }>(
      `/api/bills/${String(own)}/payments`,
      'active',
      PROFILE
    )
    expect(on.payments).toEqual([])
  })

  it("can't take a payment another bill has", async () => {
    const home = await loan()
    await bill(home, '2026-01-10')
    const one = await charge('2026-05-12')
    await plainBill(one, 'Sample insurance')
    await expect(press(home, [one])).rejects.toThrow('That transaction already pays a bill.')
  })

  it('goes to the bill where the bill has its date open', async () => {
    const home = await loan()
    const own = await bill(home, '2026-01-10')
    const one = await charge('2026-05-12')
    expect(await linked(home, [one])).toMatchObject({ billId: own, linked: 1 })
    expect((await linkOf(home, one.id)).map(([source]) => source)).toEqual(['bill'])
  })

  it('goes to the loan itself for a month before the bill starts', async () => {
    const home = await loan()
    const own = await bill(home, '2026-01-10')
    const older = await charge('2025-05-12')
    const result = await linked(home, [older])
    expect(result).toMatchObject({ billId: null, linked: 1, leftOut: 0 })
    expect(result.as).toEqual({ role: 'installment', due_date: '2025-05-10' })
    expect(await linkOf(home, older.id)).toEqual([['loan', 'installment', '2025-05-10', 500]])
    expect((await bills()).map((b) => b.id)).toEqual([own])
  })

  it('asks about a second one the month the bill has paid', async () => {
    const home = await loan()
    const own = await bill(home, '2026-01-10')
    await linked(home, [await charge('2026-05-10')])
    const second = await charge('2026-05-14')
    expect((await asked(home, second)).dues[0]).toMatchObject({
      due_date: '2026-05-10',
      paid: { on: '2026-05-10', by: 'bill' },
    })
    const result = await linked(home, [second], { role: 'installment', due_date: '2026-05-10' })
    expect(result.billId).toBeNull()
    expect(await linkOf(home, second.id)).toEqual([['loan', 'installment', '2026-05-10', 500]])
    expect((await bills()).map((b) => b.id)).toEqual([own])
  })

  it('leaves a date where Mark paid wrote the expense to Payments to check', async () => {
    const home = await loan()
    const own = await bill(home, '2026-12-10')
    await apiPost(`/api/bills/${String(own)}/mark-paid`, {}, PROFILE)
    const one = await charge('2026-12-10')
    const result = await linked(home, [one])
    expect(result).toMatchObject({ billId: own, linked: 0, toCheck: 1 })
    expect(result.show).toBeUndefined()
    // Of several it is counted there, not among those to open.
    const november = await charge('2026-11-10')
    expect(await linked(home, [november, one])).toMatchObject({
      linked: 1,
      toCheck: 1,
      unclear: 0,
    })
  })

  it("leaves one for the bill's next date until that period starts, and says so", async () => {
    const home = await loan()
    // Due on 13 December, then on the 20th: the charge of the 18th is for the later one.
    const own = await bill(home, '2026-12-13', 'weekly')
    const early = await charge('2026-12-18')
    const result = await linked(home, [early])
    expect(result).toMatchObject({ billId: own, linked: 0, early: 1 })
    expect(result.show).toBeUndefined()
    expect(await linkOf(home, early.id)).toEqual([])
    const november = await charge('2026-11-10')
    expect(await linked(home, [november, early])).toMatchObject({
      linked: 1,
      early: 1,
      leftOut: 1,
      unclear: 0,
    })
  })

  it("takes the bank's charge in the place of a payment made outside the app", async () => {
    const home = await loan()
    const own = await bill(home, '2026-12-10')
    await apiPost(`/api/bills/${String(own)}/mark-paid`, { kind: 'outside' }, PROFILE)
    // Its words are none of the bill's, so the bills' own matcher leaves it alone.
    const one = await charge('2026-12-10', 500, 'NORTHWIND BANK 0091')
    expect(await linked(home, [one])).toMatchObject({ billId: own, linked: 1 })
  })

  it('asks about a fee beside such a payment, and takes no place for it', async () => {
    const home = await loan()
    const own = await bill(home, '2026-12-10')
    await apiPost(`/api/bills/${String(own)}/mark-paid`, { kind: 'outside' }, PROFILE)
    const fee = await charge('2026-12-10', 15, 'Sample statement fee')
    expect((await asked(home, fee)).dues[0]).toEqual({
      due_date: '2026-12-10',
      paid: { on: null, by: 'bill' },
    })
    expect(await linkOf(home, fee.id)).toEqual([])
  })
})

describe('several payments, where a bill has some of the months', () => {
  it("take the place of one paid outside the app, a fee doesn't, a second payment waits", async () => {
    const home = await loan()
    const own = await bill(home, '2026-10-10')
    const october = await charge('2026-10-10')
    await linked(home, [october])
    await apiPost(`/api/bills/${String(own)}/mark-paid`, { kind: 'outside' }, PROFILE)
    const second = await charge('2026-10-12')
    const fee = await charge('2026-12-12', 15, 'Sample statement fee')
    expect(await linked(home, [second, fee])).toMatchObject({ linked: 0, unclear: 2 })
    expect(await linkOf(home, second.id)).toEqual([])
    const december = await charge('2026-12-10', 500, 'NORTHWIND BANK 0091')
    expect(await linked(home, [second, fee, december])).toMatchObject({
      billId: own,
      linked: 1,
      unclear: 2,
    })
    expect(await linkOf(home, december.id)).toEqual([['bill', 'installment', '2026-12-10', 500]])
  })

  it('leave a fee and the plain bill it is on alone', async () => {
    const home = await loan()
    const fee = await charge('2026-11-17', 15, 'Sample account fee')
    const plain = await plainBill(fee, 'Account fee')
    const december = await charge('2026-12-10')
    const result = await linked(home, [fee, december])
    expect(result).toMatchObject({ linked: 1, taken: 1, unclear: 0 })
    expect(result.show).toEqual({ charge: december.id })
    expect((await bills()).find((b) => b.id === plain)!.loan_id).toBeNull()
  })

  it("leave one that pays another loan's bill, and link the rest", async () => {
    const home = await loan()
    const theirs = await charge('2026-11-10')
    await linked(await loan('Sample boat loan'), [theirs])
    const december = await charge('2026-12-10', 500, 'NORTHWIND BANK 0091')
    expect(await linked(home, [theirs, december])).toMatchObject({
      linked: 1,
      taken: 1,
      unclear: 0,
    })
    expect(await linkOf(home, theirs.id)).toEqual([])
  })

  it('go to the plain bill one of them is on, for its months, old ones too', async () => {
    const home = await loan()
    const march = await charge('2025-03-10')
    const plain = await plainBill(march)
    const april = await charge('2025-04-10')
    expect(await linked(home, [march, april])).toMatchObject({
      billId: plain,
      linked: 2,
      taken: 0,
      unclear: 0,
    })
    expect(await linkOf(home, april.id)).toEqual([['bill', 'installment', '2025-04-10', 500]])
  })

  it("don't lose a month to a payment another bill has", async () => {
    const home = await loan()
    const own = await bill(home, '2026-08-10')
    const theirs = await charge('2026-08-10')
    await plainBill(theirs, 'Sample insurance')
    const august = await charge('2026-08-12', 500, 'NORTHWIND BANK 0091')
    expect(await linked(home, [theirs, august])).toMatchObject({ billId: own, linked: 1 })
    expect(await linkOf(home, august.id)).toEqual([['bill', 'installment', '2026-08-10', 500]])
  })

  it("start a bill with the latest one's account", async () => {
    const home = await loan()
    const account = async (name: string) =>
      (await apiPost<{ id: number }>('/api/accounts', { name, type: 'checking' }, PROFILE)).id
    const [before, now] = [await account('Old bank'), await account('New bank')]
    await linked(home, [
      { ...(await charge('2026-11-10')), account_id: before },
      { ...(await charge('2026-12-10')), account_id: now },
    ])
    const [added] = await apiGet<{ account_id: number }[]>('/api/bills', 'active', PROFILE)
    expect(added!.account_id).toBe(now)
  })
})

describe('several payments', () => {
  it('go each to its month on a loan nothing is linked to, when all are old', async () => {
    const home = await loan()
    const march = await charge('2025-03-12')
    const april = await charge('2025-04-11')
    expect(await linked(home, [march, april])).toMatchObject({
      billId: null,
      linked: 2,
      unclear: 0,
    })
    expect(await linkOf(home, march.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await bills()).toEqual([])
  })

  it('get it its bill when the latest is of the last two months', async () => {
    const home = await loan()
    const all = []
    for (const due of DUE.slice(-6)) all.push(await charge(due))
    const result = await linked(home, all)
    expect(result).toMatchObject({ linked: 6, leftOut: 0 })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('start the bill of a loan with nothing due yet', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const result = await linked(home, [await charge('2026-11-14'), await charge('2026-12-14')])
    expect(result).toMatchObject({ linked: 2 })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('pass over one the loan has already, and count one another loan has as left out', async () => {
    const home = await loan()
    const other = await loan('Sample boat loan')
    await review(home, ['2025-03-10', '2025-04-10', '2025-05-10'])
    const extra = await charge('2025-03-11')
    await linked(home, [extra], { role: 'extra' })
    const theirs = await charge('2025-04-11')
    await linked(other, [theirs], { role: 'extra' })
    const may = await charge('2025-05-12')
    expect(await linked(home, [extra, theirs, may])).toMatchObject({
      linked: 1,
      taken: 1,
      unclear: 0,
    })
    expect(await linkOf(home, extra.id)).toEqual([['loan', 'extra', '2025-03-11', 500]])
    expect(await linkOf(home, theirs.id)).toEqual([])
    expect(await linkOf(home, may.id)).toEqual([['loan', 'installment', '2025-05-10', 500]])
  })

  it('make the plain bill one of them pays the loan payment, as before', async () => {
    const home = await loan()
    await review(home, ['2026-10-10', '2026-11-10'])
    const october = await charge('2026-10-10')
    const plain = await plainBill(october)
    const november = await charge('2026-11-10')
    const result = await linked(home, [october, november])
    expect(result).toMatchObject({ billId: plain })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[plain, home.id]])
  })

  it("all on one plain bill already are linked, for the bill is the loan's", async () => {
    const home = await loan()
    const november = await charge('2026-11-10')
    const plain = await plainBill(november)
    const december = await charge('2026-12-10')
    await apiPost(`/api/bills/${String(plain)}/mark-paid`, { transactionId: december.id }, PROFILE)
    const result = await linked(home, [november, december])
    expect(result).toMatchObject({ billId: plain, linked: 2, taken: 0, unclear: 0 })
    expect(result.show).toEqual({ charge: december.id })
    expect(result.runId).toBeUndefined()
  })

  it('on two plain bills are refused, and neither bill changes', async () => {
    const home = await loan()
    const [november, december] = [await charge('2026-11-10'), await charge('2026-12-10')]
    await plainBill(november, 'First')
    await plainBill(december, 'Second')
    await expect(press(home, [november, december])).rejects.toThrow('These payments are on 2 bills')
    expect((await bills()).map((b) => b.loan_id)).toEqual([null, null])
  })

  it("offer no Undo where a plain bill became the loan's too", async () => {
    const home = await loan()
    const november = await charge('2026-11-10')
    const plain = await plainBill(november)
    const march = await charge('2025-03-10')
    const result = await linked(home, [march, november])
    expect(result).toMatchObject({ billId: plain, linked: 2, unclear: 0 })
    expect(result.runId).toBeUndefined()
    expect(await linkOf(home, march.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
  })

  it('that started a bill can be shown', async () => {
    const home = await loan()
    const all = [await charge('2026-11-10'), await charge('2026-12-10')]
    const result = await linked(home, all)
    expect(result).toMatchObject({ linked: 2, show: { charge: all[1]!.id } })
  })

  it('of one premium a month start no bill', async () => {
    const home = await loan()
    const all = []
    for (const due of DUE.slice(-3)) all.push(await charge(due, 130))
    expect(await linked(home, all)).toMatchObject({ billId: null, linked: 0, unclear: 3 })
    expect(await bills()).toEqual([])
  })

  it("go to the loan's bill where it has one, also when newer months stand on the loan", async () => {
    const home = await loan()
    const own = await bill(home, '2026-01-10')
    await linkOnLoan(home, ['2026-08-10'])
    const result = await linked(home, [await charge('2026-05-12'), await charge('2026-06-12')])
    expect(result).toMatchObject({ billId: own, linked: 2 })
  })

  it("older than the loan's bill go each to its month on the loan, the others to the bill", async () => {
    const home = await loan()
    const own = await bill(home, '2026-06-10')
    const old = [await charge('2025-03-12'), await charge('2025-04-11')]
    const fee = await charge('2026-07-02', 15)
    const july = await charge('2026-07-10')
    const result = await linked(home, [...old, fee, july])
    expect(result).toMatchObject({ billId: own, linked: 3, leftOut: 0, unclear: 1 })
    // Undo would take back the loan's own part alone.
    expect(result.runId).toBeUndefined()
    expect(result.show).toHaveProperty('run')
    expect(await linkOf(home, old[0]!.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await linkOf(home, july.id)).toEqual([['bill', 'installment', '2026-07-10', 500]])
    expect(await linkOf(home, fee.id)).toEqual([])
    // Pressed again, all but the fee are there.
    expect(await linked(home, [...old, fee, july])).toMatchObject({ linked: 0, unclear: 1 })
  })

  it('all older than the bill can be taken back in one press', async () => {
    const home = await loan()
    await bill(home, '2026-06-10')
    const result = await linked(home, [await charge('2025-03-12'), await charge('2025-04-11')])
    expect(result).toMatchObject({ linked: 2, unclear: 0 })
    expect(result.runId).toBeDefined()
  })

  it('give a month to the one nearest its amount, then its day, not to the earliest', async () => {
    const home = await loan()
    const premium = await charge('2025-03-10', 380)
    const march = await charge('2025-03-13')
    const late = await charge('2025-06-28')
    const july = await charge('2025-07-10')
    expect(await linked(home, [premium, march, late, july])).toMatchObject({
      linked: 2,
      unclear: 2,
    })
    expect(await linkOf(home, march.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await linkOf(home, july.id)).toEqual([['loan', 'installment', '2025-07-10', 500]])
  })

  it('start a bill at the first of the months in a row up to now, never at an old one', async () => {
    const home = await loan()
    const old = await charge('2025-01-10')
    const recent = [await charge('2026-11-10'), await charge('2026-12-10')]
    const result = await linked(home, [old, ...recent])
    expect(result).toMatchObject({ linked: 3, unclear: 0 })
    expect(await linkOf(home, old.id)).toEqual([['loan', 'installment', '2025-01-10', 500]])
    const [added] = await apiGet<{ id: number; due_date: string }[]>(
      '/api/bills',
      'active',
      PROFILE
    )
    expect(added!.id).toBe(result.billId)
    const paid = await Promise.all(recent.map((one) => linkOf(home, one.id)))
    expect(paid.map(([row]) => row![0])).toEqual(['bill', 'bill'])
  })

  it('go to the bill at what the bank takes, though the schedule says a third less', async () => {
    const home = await loan()
    const all = []
    for (const due of DUE.slice(-3)) all.push(await charge(due, 665))
    expect(await linked(home, all.slice(1))).toMatchObject({ billId: null, linked: 0, unclear: 2 })
    const result = await linked(home, [...all, await charge('2026-12-17', 15)])
    expect(result).toMatchObject({ linked: 3, unclear: 1, show: { charge: all[2]!.id } })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('of half the installment are its months, of less they are none', async () => {
    const months = async (amount: number) => {
      const home = await loan()
      const all = []
      for (const due of DUE.slice(-3)) all.push(await charge(due, amount))
      return linked(home, all)
    }
    expect(await months(249)).toMatchObject({ linked: 0, unclear: 3 })
    expect(await months(250)).toMatchObject({ linked: 3, unclear: 0 })
  })

  it('of one amount that is no installment are none of its months', async () => {
    const home = await loan()
    const fees = []
    for (const due of DUE.slice(-3)) fees.push(await charge(due, 15))
    expect(await linked(home, fees)).toMatchObject({ billId: null, linked: 0, unclear: 3 })
  })

  it('all go to the bill of the loan just added from them, whatever it expects', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const all = []
    for (const due of DUE.slice(-8)) all.push(await charge(due, 1200 + all.length))
    const result = await linked(home, all, { role: 'installment' })
    expect(result).toMatchObject({ linked: 8, unclear: 0 })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('before a loan with nothing due yet: those in a row go to its bill, an old one waits', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const old = await charge('2024-03-10')
    const all = []
    for (const due of DUE.slice(-6)) all.push(await charge(due))
    const result = await linked(home, [old, ...all.slice(0, -1)])
    expect(result).toMatchObject({ linked: 5, unclear: 1 })
    // None of them has a row on the schedule.
    expect(result.show).toBeUndefined()
    expect(await linkOf(home, old.id)).toEqual([])
  })

  it('add no bill for fees, nor for an old month beside a recent fee', async () => {
    const home = await loan()
    const fees = [await charge('2026-11-17', 15), await charge('2026-12-17', 15)]
    expect(await linked(home, fees)).toMatchObject({ billId: null, linked: 0, unclear: 2 })
    const old = await charge('2025-01-10')
    expect(await linked(home, [old, fees[1]!])).toMatchObject({ billId: null, linked: 1 })
    expect(await bills()).toEqual([])
  })

  it("leave one another bill has, and link the rest to the loan's bill", async () => {
    const home = await loan()
    const own = await bill(home, '2026-06-10')
    const theirs = await charge('2026-07-10')
    const plain = await plainBill(theirs, 'Sample insurance')
    const august = await charge('2026-08-10')
    expect(await linked(home, [theirs, august])).toMatchObject({
      billId: own,
      linked: 1,
      taken: 1,
      unclear: 0,
    })
    expect((await bills()).find((b) => b.id === plain)!.loan_id).toBeNull()
  })

  it('older than the linked months go each to its own, and one that fits none is left out', async () => {
    const home = await loan()
    await review(home, ['2025-03-10', '2025-04-10'])
    const march = await charge('2025-03-12')
    const april = await charge('2025-04-11')
    const twice = await charge('2025-04-13')
    const fee = await charge('2025-05-17', 15)
    const result = await linked(home, [march, april, twice, fee])
    expect(result).toMatchObject({ billId: null, linked: 2, leftOut: 0, unclear: 2 })
    expect(await linkOf(home, march.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await linkOf(home, april.id)).toEqual([['loan', 'installment', '2025-04-10', 500]])
    expect([...(await linkOf(home, twice.id)), ...(await linkOf(home, fee.id))]).toEqual([])
    expect(await bills()).toEqual([])
    await takeBackRun(home, result.runId!)
    expect([...(await linkOf(home, march.id)), ...(await linkOf(home, april.id))]).toEqual([])
  })

  it('newer than the linked months get the loan its bill, as before', async () => {
    const home = await loan()
    await review(home, ['2026-11-10', '2026-12-10'])
    const result = await linked(home, [await charge('2026-11-12'), await charge('2026-12-12')])
    expect(result).toMatchObject({ linked: 2, leftOut: 0 })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('writes nothing when none of them is plainly a month', async () => {
    const home = await loan()
    await review(home)
    const result = await linked(home, [
      await charge('2025-05-17', 15),
      await charge('2025-06-17', 15),
    ])
    expect(result).toMatchObject({ billId: null, linked: 0, unclear: 2 })
    expect(result.runId).toBeUndefined()
    expect(await bills()).toEqual([])
  })
})

describe('a payment the loan has already', () => {
  it('that pays no month opens at its line', async () => {
    const home = await loan()
    const fee = await charge('2025-03-17', 15)
    await linked(home, [fee], { role: 'fee' })
    const again = await linked(home, [fee])
    expect(again).toMatchObject({ already: true, show: { charge: fee.id } })
  })
})

describe('a part of a month, answered as that month', () => {
  const PART = { role: 'installment', due_date: '2026-12-10' } as const

  it('goes to the loan itself, and starts no bill of its amount', async () => {
    const home = await loan()
    const part = await charge('2026-12-10', 100)
    expect(await linked(home, [part], PART)).toMatchObject({ billId: null, linked: 1 })
    expect(await linkOf(home, part.id)).toEqual([['loan', 'installment', '2026-12-10', 100]])
    expect(await bills()).toEqual([])
  })

  it('starts one from three quarters of the installment on', async () => {
    const home = await loan()
    const most = await charge('2026-12-10', 375)
    const result = await linked(home, [most], PART)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('starts the bill of a loan just added from it, whatever its amount', async () => {
    const home = await loan()
    const part = await charge('2026-12-10', 100)
    const result = await linked(home, [part], { role: 'installment' })
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[result.billId, home.id]])
  })

  it('goes to the first month of a loan with nothing due yet', async () => {
    const home = await loan('Sample home loan', '2027-01-10')
    const part = await charge('2026-12-17', 100)
    const due_date = (await asked(home, part)).dues[0]!.due_date
    expect(await linked(home, [part], { role: 'installment', due_date })).toMatchObject({
      billId: null,
      linked: 1,
    })
    expect(await linkOf(home, part.id)).toEqual([['loan', 'installment', due_date, 100]])
    expect(await bills()).toEqual([])
  })
})

describe('a plain bill with months of its own', () => {
  /** A plain bill whose words find `NORTHWIND BANK`, with `payments` on it. */
  const worded = async (payments: PaymentCharge[], name = 'Northwind Bank') => {
    const id = await plainBill(payments[0]!, name)
    await apiPut(`/api/bills/${String(id)}`, { payee_pattern: 'northwind bank' }, PROFILE)
    for (const one of payments.slice(1)) {
      await apiPost(`/api/bills/${String(id)}/mark-paid`, { transactionId: one.id }, PROFILE)
    }
    return id
  }
  const bank = (date: string, amount = 500) => charge(date, amount, 'NORTHWIND BANK')
  const paidTwice = async (home: PickedLoan) => {
    const dues = (await readHistory(home)).linked.map((l) => l.due_date)
    return dues.filter((due, i) => dues.indexOf(due) !== i)
  }

  it('has a month the second payment picked would pay again: it waits', async () => {
    const home = await loan()
    const first = await charge('2026-11-10')
    const plain = await plainBill(first)
    const second = await charge('2026-11-14')
    const result = await linked(home, [first, second])
    expect(result).toMatchObject({ billId: plain, linked: 1, unclear: 1 })
    expect(await linkOf(home, second.id)).toEqual([])
    expect(await paidTwice(home)).toEqual([])
  })

  it('also when that month was not picked with it, and no Undo leaves the bill behind', async () => {
    const home = await loan()
    const [october, november] = [await charge('2026-10-10'), await charge('2026-11-10')]
    const plain = await worded([october, november])
    const again = await charge('2026-10-14')
    const march = await charge('2025-03-10')
    const result = await linked(home, [november, again, march])
    expect(result).toMatchObject({ billId: plain, linked: 2, unclear: 1 })
    expect(result.runId).toBeUndefined()
    expect(await linkOf(home, again.id)).toEqual([])
    expect(await paidTwice(home)).toEqual([])
  })

  it('is asked about before anything is written, when its words find the one pressed', async () => {
    const home = await loan()
    const plain = await worded([await bank('2026-12-10')])
    const second = await bank('2026-12-14')
    const ask = await asked(home, second)
    expect(ask.dues[0]).toEqual({ due_date: '2026-12-10', paid: { on: null, by: 'bill' } })
    expect(ask.dues).toHaveLength(2)
    expect((await bills()).map((b) => [b.id, b.loan_id])).toEqual([[plain, null]])
    // Answered all the same, it is linked, and Undo isn't offered: it wouldn't take the bill back.
    const result = await linked(home, [second], { role: 'installment', due_date: '2026-12-10' })
    expect(result).toMatchObject({ linked: 1 })
    expect(result.runId).toBeUndefined()
  })

  it('takes the next month of the one its words find', async () => {
    const home = await loan()
    const plain = await worded([await bank('2026-11-10')])
    // The bills' own matcher may have put it there by its words already.
    const december = await bank('2026-12-10')
    expect(await linked(home, [december])).toMatchObject({
      billId: plain,
      show: { charge: december.id },
    })
    expect(await linkOf(home, december.id)).toEqual([['bill', 'installment', '2026-12-10', 500]])
  })

  it("isn't the loan's for a fee that was put on it", async () => {
    const home = await loan()
    const plain = await plainBill(await charge('2026-10-10'), 'Rent')
    const fee = await charge('2026-11-10', 15)
    await apiPost(`/api/bills/${String(plain)}/mark-paid`, { transactionId: fee.id }, PROFILE)
    await expect(press(home, [fee])).rejects.toThrow('That transaction already pays a bill.')
    const december = await bank('2026-12-10')
    expect(await linked(home, [fee, december])).toMatchObject({ linked: 1, taken: 1 })
    expect((await bills()).find((b) => b.id === plain)!.loan_id).toBeNull()
    // With the bill's own words the December payment takes the bill along, and what is on it counts.
    const other = await loan('Sample boat loan')
    const latest = await charge('2026-12-11')
    const result = await linked(other, [fee, latest])
    expect(result).toMatchObject({ billId: plain, linked: 2, taken: 0, unclear: 0 })
  })

  it('gives a month paid outside the app to the payment, with no question', async () => {
    const home = await loan()
    const plain = await worded([await bank('2026-11-10')])
    await apiPost(`/api/bills/${String(plain)}/mark-paid`, { kind: 'outside' }, PROFILE)
    // Of another amount than the bill's, so the bills' own matcher leaves it to the person.
    const december = await bank('2026-12-10', 440)
    expect(await linked(home, [december])).toMatchObject({ billId: plain, linked: 1 })
    expect(await linkOf(home, december.id)).toEqual([['bill', 'installment', '2026-12-10', 440]])
  })

  it("isn't asked about where the loan has its own bill", async () => {
    const home = await loan()
    const own = await bill(home, '2026-12-10')
    await worded([await bank('2026-12-10')], 'Sample insurance')
    const second = await bank('2026-12-14')
    expect(await linked(home, [second])).toMatchObject({ billId: own, linked: 1 })
  })

  it('that took none of them leaves no Undo for the rest, and pays nothing twice', async () => {
    const home = await loan()
    const plain = await worded([await bank('2026-11-10'), await bank('2026-12-10')])
    const [march, again] = [await charge('2025-03-10'), await bank('2026-12-14')]
    const result = await linked(home, [march, again])
    expect(result).toMatchObject({ billId: plain, linked: 1, unclear: 1 })
    expect(result.runId).toBeUndefined()
    expect(await linkOf(home, march.id)).toEqual([['loan', 'installment', '2025-03-10', 500]])
    expect(await paidTwice(home)).toEqual([])
  })

  it("stays the bank's fee, though the installment has the same words", async () => {
    const home = await loan()
    const fee = await bank('2026-11-17', 15)
    const feeBill = await worded([fee], 'Account fee')
    const december = await bank('2026-12-10')
    const result = await linked(home, [december])
    expect(result.linked).toBe(1)
    expect(result.billId).not.toBe(feeBill)
    expect((await bills()).find((b) => b.id === feeBill)!.loan_id).toBeNull()
    const other = await loan('Sample boat loan')
    const november = await bank('2026-11-10')
    expect(await linked(other, [fee, november])).toMatchObject({ linked: 1, taken: 1, unclear: 0 })
    expect((await bills()).find((b) => b.id === feeBill)!.loan_id).toBeNull()
  })

  it("stays a fee's bill, though it took an installment for its own", async () => {
    const home = await loan()
    const feeBill = await worded([await bank('2026-10-17', 15)], 'Account fee')
    const november = await bank('2026-11-10')
    await apiPost(
      `/api/bills/${String(feeBill)}/mark-paid`,
      { transactionId: november.id },
      PROFILE
    )
    await expect(press(home, [november])).rejects.toThrow('That transaction already pays a bill.')
    const december = await charge('2026-12-10')
    expect(await linked(home, [november, december])).toMatchObject({ linked: 1, taken: 1 })
    expect((await bills()).find((b) => b.id === feeBill)!.loan_id).toBeNull()
  })
})

describe('a loan without a plan', () => {
  it("gets the payment the bill's way", async () => {
    const home = await loan()
    const real = await readHistory(home)
    vi.spyOn(historyApi, 'readHistory').mockResolvedValue({ ...real, due: [], next: null })
    expect(await linked(home, [await charge('2026-12-10')])).toMatchObject({ linked: 1 })
    expect((await bills()).map((b) => b.loan_id)).toEqual([home.id])
  })
})

describe('a payment of another profile', () => {
  it('is never linked to the loan', async () => {
    const home = await loan()
    const theirs = { ...(await charge('2025-03-10')), profile_id: 2 }
    await expect(press(home, [theirs])).rejects.toThrow('The loan is of another profile.')
  })
})

describe('while bills are read by something else, which links payments by itself', () => {
  /** Has `read` happen right before each Mark paid. */
  const beforeEachMarkPaid = (read: () => Promise<unknown>) => {
    const real = api.apiPost
    vi.spyOn(api, 'apiPost').mockImplementation(async (path: string, ...rest) => {
      if (path.endsWith('/mark-paid')) await read()
      return real(path, ...rest)
    })
  }

  it('the payment linked that way counts as linked', async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    beforeEachMarkPaid(bills)
    const result = await linked(home, [one])
    expect(result).toMatchObject({ linked: 1, leftOut: 0, show: { charge: one.id } })
    expect(await linkOf(home, one.id)).toEqual([['bill', 'installment', '2026-12-10', 500]])
  })

  it('a month its double took is asked about, not paid twice', async () => {
    const home = await loan()
    await charge('2026-12-10')
    const double = await charge('2026-12-10')
    beforeEachMarkPaid(bills)
    const ask = await asked(home, double)
    expect(ask.dues[0]).toMatchObject({ due_date: '2026-12-10', paid: { by: 'bill' } })
    expect(await linkOf(home, double.id)).toEqual([])
  })

  it('and that read is never one of our own pages: they hear of one write, at the end', async () => {
    const home = await loan()
    const all = [await charge('2026-11-10'), await charge('2026-12-10')]
    let heard = 0
    const stop = createRoot((dispose) => {
      createEffect(
        on(
          () => entityVersion('bills'),
          () => {
            heard += 1
          },
          { defer: true }
        )
      )
      return dispose
    })
    const heardBefore: number[] = []
    beforeEachMarkPaid(async () => {
      heardBefore.push(heard)
    })
    expect(await linked(home, all)).toMatchObject({ linked: 2 })
    expect(heardBefore).toEqual([0, 0])
    expect(heard).toBe(1)
    stop()
  })

  it('it counts too when the look for it on the bill fails', async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    beforeEachMarkPaid(bills)
    const real = api.apiGet
    vi.spyOn(api, 'apiGet').mockImplementation(async (path: string, ...rest) => {
      if (path.endsWith('/payments')) throw new ApiError(500, 'Broken')
      return real(path, ...rest)
    })
    expect(await linked(home, [one])).toMatchObject({ linked: 1, leftOut: 0 })
    expect(await linkOf(home, one.id)).toEqual([['bill', 'installment', '2026-12-10', 500]])
  })
})

describe('a server without the history route', () => {
  it("answers 404, and the payment goes the bill's way", async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    vi.spyOn(historyApi, 'readHistory').mockRejectedValue(new ApiError(404, 'Not found'))
    expect(await linked(home, [one])).toMatchObject({ linked: 1 })
    expect((await bills()).map((b) => b.loan_id)).toEqual([home.id])
  })

  it('is not what a loan deleted meanwhile answers', async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    await apiDelete(`/api/loans/${String(home.id)}`, PROFILE)
    await expect(press(home, [one])).rejects.toThrow('Loan not found')
    expect(await bills()).toEqual([])
  })

  it('that fails otherwise writes nothing', async () => {
    const home = await loan()
    const one = await charge('2026-12-10')
    vi.spyOn(historyApi, 'readHistory').mockRejectedValue(new ApiError(500, 'Broken'))
    await expect(press(home, [one])).rejects.toThrow('Broken')
    expect(await bills()).toEqual([])
  })
})

describe('what the dialog is told about the payment', () => {
  const at = (id: number, date: string): PaymentCharge => ({
    id,
    date,
    amount: 500,
    profile_id: 1,
    description: 'NORTHWIND BANK LOAN 0091',
  })

  it('is the day of one, and no day for several', () => {
    expect(chargesSource(at(1, '2025-03-12'))).toMatchObject({
      amount: 500,
      firstDate: '2025-03-12',
      on: '2025-03-12',
    })
    const several = chargesSource(at(2, '2025-04-11'), [at(1, '2025-03-12')])
    expect(several).toMatchObject({ amount: 500, firstDate: '2025-03-12' })
    expect(several.on).toBeUndefined()
  })
})
