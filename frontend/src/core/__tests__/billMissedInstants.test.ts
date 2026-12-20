/**
 * A miss reads two instants, when the bill was added and when a payment was recorded, on the
 * person's calendar (shared/billMissed.ts): the app in the device's zone, the Worker with a reader
 * in the person's zone (worker/src/billMissed.ts passes dayOfInstant). Their first ten characters
 * are UTC's day, which in Zagreb after midnight is the day before. Zagreb is UTC+2 until 01:00 UTC
 * on 25 October 2026 and UTC+1 from then. Invented bill and dates.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { missedPayment } from '../../../../shared/billMissed'
import { dayOfInstant } from '../../../../shared/calendarDate'
import type { MissedBill, MissedPaymentRow } from '../../../../shared/billMissed'

const hostZone = process.env.TZ
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

const ZAGREB = 'Europe/Zagreb'
const today = '2026-12-01'

/** Missed payments of a monthly bill due on the 20th, grace 5 days, in the app or on the Worker. */
function misses(bill: MissedBill, payments: MissedPaymentRow[], runtime: 'app' | 'worker') {
  process.env.TZ = runtime === 'app' ? ZAGREB : 'UTC'
  return missedPayment({
    bill,
    payments,
    today,
    importedThrough: null,
    ...(runtime === 'worker'
      ? { dayOfInstant: (value: unknown) => dayOfInstant(value, ZAGREB) }
      : {}),
  })?.misses
}

describe('a miss, on the person’s calendar', () => {
  // October's grace ran out at the end of the 25th. 23:30 UTC on the 25th is 00:30 on the 26th in
  // Zagreb, on winter time: the payment came late, so October counts as a miss too.
  const bill = {
    frequency: 'monthly',
    due_date: '2026-09-20',
    is_active: 1,
    created_at: '2026-09-01 08:00:00',
  }
  const recordedAt = (createdAt: string): MissedPaymentRow[] => [
    {
      occurrence: '2026-09-20',
      kind: 'recorded',
      paid_date: '2026-09-20',
      created_at: '2026-09-20 10:00:00',
    },
    { occurrence: '2026-10-20', kind: 'recorded', paid_date: '2026-10-26', created_at: createdAt },
  ]

  for (const runtime of ['app', 'worker'] as const) {
    it(`counts a payment recorded at 00:30 on the 26th as late (${runtime})`, () => {
      expect(misses(bill, recordedAt('2026-10-25 23:30:00'), runtime)).toBe(2)
      // 22:30 UTC on the 25th is still 23:30 on the 25th in Zagreb: in time.
      expect(misses(bill, recordedAt('2026-10-25 22:30:00'), runtime)).toBe(1)
    })

    it(`asks nothing of a date before the bill was added at 00:30 on 21 October (${runtime})`, () => {
      // 22:30 UTC on the 20th is 00:30 on the 21st in Zagreb, on summer time: the 20th came first.
      const added = {
        frequency: 'monthly',
        due_date: '2026-10-20',
        is_active: 1,
        created_at: '2026-10-20 22:30:00',
      }
      expect(misses(added, [], runtime)).toBe(1)
    })
  }
})
