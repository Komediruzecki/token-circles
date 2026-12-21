/**
 * A plan that stopped charging is listed by the scan but starts unticked, and Getting started does
 * not count it (worthTracking serves both). Measured from the profile's newest row, not from
 * today: an account whose statements stop in October keeps its October finds. Invented charges.
 */
import { describe, expect, it } from 'vitest'
import { detectSubscriptions, worthTracking } from '../subscriptionDetection'
import type { DetectableTransaction } from '../subscriptionDetection'

const TODAY = '2026-12-21'
let id = 1
const netflix = (months: number[]): DetectableTransaction[] =>
  months.map((m) => ({
    id: id++,
    description: 'NETFLIX.COM',
    amount: 9.99,
    date: `2026-${String(m).padStart(2, '0')}-03`,
    type: 'expense',
    currency: 'EUR',
  }))
const cafe = (date: string): DetectableTransaction => ({
  id: id++,
  description: 'EXAMPLE CAFE',
  amount: 4.5,
  date,
  type: 'expense',
  currency: 'EUR',
})
const find = (rows: DetectableTransaction[]) => {
  const hit = detectSubscriptions(rows, [], { today: TODAY }).find((f) => f.name === 'Netflix')
  expect(hit).toBeDefined()
  return hit!
}

describe('a plan whose charges stopped', () => {
  it('is listed, unticked, when its last charge is months before the newest row', () => {
    const cancelled = find([...netflix([1, 2, 3, 4, 5]), cafe('2026-12-15')])
    expect(cancelled.confidence).toBe('high')
    expect(worthTracking(cancelled)).toBe(false)
  })

  it('is ticked when the statements themselves stop, in October, with its last charge', () => {
    const running = find([...netflix([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), cafe('2026-10-20')])
    expect(worthTracking(running)).toBe(true)
  })

  it('is ticked a month after its last charge', () => {
    const running = find([...netflix([7, 8, 9, 10, 11]), cafe('2026-12-15')])
    expect(worthTracking(running)).toBe(true)
  })
})
