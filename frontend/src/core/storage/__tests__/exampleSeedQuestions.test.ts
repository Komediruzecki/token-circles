/**
 * The example's own rows never ask to be a bill's payment (Payments to check). On the first days of
 * a month they did: the month's "Transport pass" shared a word with Xbox Game Pass, and the row
 * "Car insurance" the whole name of a bill still to come.
 */
import { describe, expect, it } from 'vitest'
import { matchBillPayments } from '../../../../../shared/billMatcher'
import { localDay, planExampleProfiles } from '../exampleSeed'
import type { MatchBill, MatchCharge } from '../../../../../shared/billMatcher'

/** What the matcher asks about one tier's rows on `today`, in words. */
function questionsOn(today: Date): string[] {
  return planExampleProfiles(today).flatMap((plan) => {
    const bills = plan.bills.map((b, at) => ({ ...b, id: at + 1 })) as unknown as MatchBill[]
    const charges = plan.transactions
      .map((t, at) => ({ ...t, id: at + 1 }))
      .filter((t) => t.type === 'expense') as unknown as MatchCharge[]
    const answer = matchBillPayments({
      bills,
      charges,
      payments: [],
      decisions: [],
      today: localDay(today),
    })
    return answer.checks.map(
      (c) =>
        `${localDay(today)} ${plan.tier}: ${bills[c.bill_id - 1].name} ` +
        `(${charges.find((t) => t.id === c.transaction_id)?.description})`
    )
  })
}

describe('the example asks nothing about its own rows', () => {
  it.each([
    ['December and January', 2026, 11],
    ['February and March', 2027, 1],
  ])(
    'on every day of %s',
    (_, year, month0) => {
      const asked: string[] = []
      for (let day = 1; day <= 59; day++) {
        asked.push(...questionsOn(new Date(year, month0, day, 12)))
      }
      expect(asked).toEqual([])
    },
    // Two months of books, matched day by day: over the usual 5 s on a busy machine.
    30_000
  )
})
