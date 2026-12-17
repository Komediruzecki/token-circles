/**
 * The example plan holds on any day it is seeded, not only on the day the suite runs: the first
 * and last days of a month, February in a leap year and not, and the turn of the year. Pure: the
 * plan exampleSeed.ts answers, read with the rules the app reads bills by.
 */
import { describe, expect, it } from 'vitest'
import { isPaidUp, nextDueDate } from '../../../../../shared/billSchedule'
import { LOAN_CATEGORIES, localDay, planExampleProfiles } from '../exampleSeed'

const LOAN_NAMES = new Set<string>(Object.values(LOAN_CATEGORIES))

const DAYS = [
  new Date(2026, 11, 17),
  new Date(2026, 11, 31),
  new Date(2027, 0, 1),
  new Date(2027, 0, 2),
  new Date(2027, 1, 28),
  new Date(2028, 1, 29),
  new Date(2028, 2, 1),
  new Date(2027, 3, 30),
  new Date(2027, 6, 15),
]

describe.each(DAYS.map((d) => [localDay(d), d] as const))(
  'the plan seeded on %s',
  (today, date) => {
    const plans = planExampleProfiles(date)

    it('dates nothing after today', () => {
      for (const plan of plans) {
        expect(plan.transactions.filter((r) => r.date > today)).toEqual([])
      }
    })

    it('has no bill overdue, each paid up to the occurrence just passed', () => {
      for (const plan of plans) {
        for (const bill of plan.bills) {
          expect(nextDueDate(bill, today) >= today, `${plan.name} ${bill.name}`).toBe(true)
          expect(bill.last_paid_date <= today).toBe(true)
          if (bill.frequency === 'monthly' && bill.last_paid_date.startsWith(today.slice(0, 7))) {
            expect(isPaidUp(bill, today)).toBe(true)
          }
        }
      }
    })

    it('budgets this month and the two before it', () => {
      for (const plan of plans) {
        const months = new Set(plan.budgets.map((b) => b.start_date))
        expect(months.size).toBe(3)
        expect(months.has(`${today.slice(0, 7)}-01`)).toBe(true)
      }
    })

    it('keeps Checking above zero after the opening', () => {
      for (const plan of plans) {
        const opening = plan.anchors[0].as_of_date
        let balance = plan.anchors.find((a) => a.account === 'checking')!.balance
        const rows = plan.transactions
          .filter((r) => r.date > opening && r.account === 'checking')
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        for (const row of rows) {
          balance += row.type === 'income' ? row.amount : -row.amount
          expect(balance, `${plan.name} Checking on ${row.date}`).toBeGreaterThan(0)
        }
      }
    })

    it('spends no more in any month than it earns, for Mid and High', () => {
      for (const plan of plans.filter((p) => p.tier !== 'low')) {
        const byMonth = new Map<string, number>()
        for (const row of plan.transactions) {
          // Transfers, and money lent or borrowed, are neither income nor spending.
          if (row.type === 'transfer' || LOAN_NAMES.has(row.category ?? '')) continue
          const month = row.date.slice(0, 7)
          byMonth.set(
            month,
            (byMonth.get(month) ?? 0) + (row.type === 'income' ? row.amount : -row.amount)
          )
        }
        for (const [month, kept] of byMonth)
          expect(kept, `${plan.name} ${month}`).toBeGreaterThanOrEqual(0)
      }
    })
  }
)
