/**
 * Charges pay bills on their own in local-first mode (idb.ts checkBillPayments), beyond what the
 * contract scenarios (shared/contract/scenarios/billMatching.ts) send to both runtimes: undoing a
 * payment the matcher made keeps the charge from paying the bill again on the next read. Invented
 * names and amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adapter } from '../handlers/helpers'
import { dashboardMain } from '../handlers/importExport'
import { getDB } from '../idb.js'
import {
  billsCalendar,
  billsList,
  billsMarkUnpaid,
  billsPaymentsToCheck,
  billsUpcoming,
} from '../localHandlers.js'

let billId: number
let chargeId: number

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-14T12:00:00'))
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of [
    'profiles',
    'bills',
    'bill_payments',
    'bill_match_decisions',
    'transactions',
    'settings',
  ] as const) {
    await db.clear(store)
  }
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01' })
  billId = (await db.add('bills', {
    profile_id: 1,
    name: 'Example Streaming',
    amount: 9.99,
    frequency: 'monthly',
    due_date: '2026-01-15',
    is_active: 1,
    last_paid_date: null,
  })) as number
  chargeId = (await db.add('transactions', {
    profile_id: 1,
    description: 'EXAMPLE STREAMING 4411',
    amount: 9.99,
    amount_local: 9.99,
    currency: 'EUR',
    type: 'expense',
    date: '2026-11-14',
  } as never)) as number
})

afterEach(() => {
  vi.useRealTimers()
})

const payments = async () => (await getDB()).getAll('bill_payments')
const paid = async () =>
  ((await (await billsList()).json()) as { id: number; paid: boolean }[]).find(
    (b) => b.id === billId
  )?.paid

describe('charges paying bills in local-first mode', () => {
  it('an undone match stays undone: the charge does not pay the bill again', async () => {
    expect(await paid()).toBe(true)
    const undone = await billsMarkUnpaid({ p1: String(billId) }, {})
    expect(undone.status).toBe(200)

    expect(await paid()).toBe(false)
    expect(await payments()).toEqual([])
    expect(await (await getDB()).getAll('bill_match_decisions')).toEqual([
      expect.objectContaining({ bill_id: billId, transaction_id: chargeId, profile_id: 1 }),
    ])
    expect(((await (await billsPaymentsToCheck()).json()) as { checks: unknown[] }).checks).toEqual(
      []
    )
  })
})

describe('a read whose match fails', () => {
  // The bill as each read answers it: listed, coming up, or on its calendar day.
  const reads: [string, () => Promise<Response>, (body: any) => { paid: boolean } | undefined][] = [
    ['the list', () => billsList(), (body) => body.find((b: { id: number }) => b.id === billId)],
    [
      'coming up',
      () => billsUpcoming(),
      (body) => body.find((b: { id: number }) => b.id === billId),
    ],
    [
      'the Dashboard',
      () => dashboardMain(new URLSearchParams()),
      (body) => body.upcomingBills.find((b: { id: number }) => b.id === billId),
    ],
    [
      'the calendar',
      () => billsCalendar(),
      (body) =>
        Object.values(body.days as Record<string, { id: number; paid: boolean }[]>)
          .flat()
          .find((b) => b.id === billId),
    ],
  ]

  it.each(reads)('%s answers the bill as it is, unpaid', async (_what, read, billOf) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failed = vi
      .spyOn(adapter, 'checkBillPayments')
      .mockRejectedValue(new Error('refused by the test'))
    try {
      const reply = await read()
      expect(reply.status).toBe(200)
      expect(billOf(await reply.json())).toMatchObject({ paid: false })
      expect(failed).toHaveBeenCalled()
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining('bill payments match failed'),
        'refused by the test'
      )
      expect(await payments()).toEqual([])
    } finally {
      failed.mockRestore()
      logged.mockRestore()
    }
  })

  it('Payments to check answers nothing to check', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failed = vi
      .spyOn(adapter, 'checkBillPayments')
      .mockRejectedValue(new Error('refused by the test'))
    try {
      const reply = await billsPaymentsToCheck()
      expect(reply.status).toBe(200)
      expect(await reply.json()).toEqual({ checks: [], autopay: [] })
      expect(logged).toHaveBeenCalled()
    } finally {
      failed.mockRestore()
      logged.mockRestore()
    }
  })
})
