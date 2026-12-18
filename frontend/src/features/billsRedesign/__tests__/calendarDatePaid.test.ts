/**
 * A date on the Bill Calendar reads paid by its own payment; the list's paid flag stands in for the
 * bill's current date only (RecurringCalendar.tsx datePaid). Invented names and amounts.
 */
import { describe, expect, it } from 'vitest'
import { datePaid } from '../RecurringCalendar'
import type { RecurringRecord } from '../clusterRecurringItems'

const cleaner = {
  id: 1,
  name: 'Cleaner',
  amount: 25,
  frequency: 'weekly',
  due_date: '2026-11-02',
  paid: true,
} as unknown as RecurringRecord

describe('a calendar date of a weekly bill', () => {
  it("takes the list's paid flag on the bill's current date, so Mark paid shows at once", () => {
    expect(datePaid({ date: '2026-12-14', paid: false }, cleaner, '2026-12-16')).toBe(true)
  })

  it("keeps its own payment's answer on every other date", () => {
    expect(datePaid({ date: '2026-12-07', paid: false }, cleaner, '2026-12-16')).toBe(false)
    expect(datePaid({ date: '2026-11-30', paid: true }, cleaner, '2026-12-16')).toBe(true)
  })
})
