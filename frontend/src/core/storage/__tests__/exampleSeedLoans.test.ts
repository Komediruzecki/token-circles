/**
 * An example's loans have the payments that repaid them. Mid's car loan and High's three had none in
 * the ledger, so Month by month read "No payment found, 53 months" to every first visitor, and the
 * car's loan was no part of what Mid spends.
 *
 * - Each installment is an entry on its due date, linked to its loan as Month by month links what it
 *   finds, or paid through the loan's bill once that has started.
 * - The rest of the month makes room for it, so no month spends more than it did.
 *
 * The real seed on fake-indexeddb, read as the Loans page reads it. Every lender is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDB, seedDemoProfiles } from '../idb'
import { routeApiRequest } from '../localApiRouter'

type Row = Record<string, any>

async function get(path: string): Promise<any> {
  const res = await routeApiRequest(`/api${path}`, { method: 'GET' })
  expect(res.status, `GET ${path}`).toBe(200)
  const body = await res.json()
  return Array.isArray(body) ? body : (body.rows ?? body)
}

async function seededOn(day: Date): Promise<Map<string, number>> {
  vi.setSystemTime(day)
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await seedDemoProfiles()
  return new Map(((await db.getAll('profiles')) as Row[]).map((p) => [p.name, p.id]))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

/** Each loan of `name`, with its history as Month by month reads it once Bills has been read. */
async function histories(profiles: Map<string, number>, name: string): Promise<Row[]> {
  localStorage.setItem('currentProfileId', String(profiles.get(name)))
  await get('/bills')
  const loans = (await get('/loans')) as Row[]
  return Promise.all(
    loans.map(async (loan) => ({ ...loan, history: await get(`/loans/${loan.id}/history`) }))
  )
}

describe.each([
  // The 1st, the day most are due; the day before the car lease's; New Year's Eve.
  ['2026-12-01', { 'Car Loan': 53 }, { mortgage: 70, flat: 43, lease: 35 }],
  ['2026-12-14', { 'Car Loan': 53 }, { mortgage: 70, flat: 43, lease: 35 }],
  ['2026-12-31', { 'Car Loan': 53 }, { mortgage: 70, flat: 43, lease: 36 }],
])('on %s', (day, mid, high) => {
  it('has every installment due so far linked, and nothing to ask about', async () => {
    const profiles = await seededOn(new Date(`${day}T12:00:00`))
    const due: Record<string, number> = {
      ...mid,
      'Home Mortgage': high.mortgage,
      'Investment Property Loan': high.flat,
      'Luxury Car Lease': high.lease,
    }
    for (const name of ['Example Mid Income', 'Example High Income']) {
      for (const { name: loan, history } of await histories(profiles, name)) {
        expect(history.counts, `${loan} on ${day}`).toEqual({
          due: due[loan],
          linked: due[loan],
          found: 0,
          asked: 0,
          not_found: 0,
        })
        expect(history.questions).toEqual([])
      }
    }
  }, 30_000)
})

it('pays the car loan and the mortgage through their bills, this month too', async () => {
  const profiles = await seededOn(new Date(2026, 11, 23, 12))
  for (const [name, loan, amount] of [
    ['Example Mid Income', 'Car Loan', 338.86],
    ['Example High Income', 'Home Mortgage', 1449.9],
  ] as const) {
    const [own] = (await histories(profiles, name)).filter((l) => l.name === loan)
    const [bill] = ((await get('/bills')) as Row[]).filter((b) => b.loan_id === own.id)
    expect(bill).toMatchObject({ amount, last_paid_date: '2026-12-01' })
    const last = own.history.linked.filter((l: Row) => l.source === 'bill')
    expect(last.map((l: Row) => [l.due_date, l.amount])).toEqual([['2026-12-01', amount]])
  }
}, 30_000)

it('is repaid when its plan is over, with no bill left to pay', async () => {
  const profiles = await seededOn(new Date(2027, 8, 10, 12))
  const [car] = await histories(profiles, 'Example Mid Income')
  expect(car.history.counts).toMatchObject({ due: 60, linked: 60 })
  expect(((await get('/bills')) as Row[]).filter((b) => b.name === 'Car Loan')).toEqual([])
}, 30_000)
