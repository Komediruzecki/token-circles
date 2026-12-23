/**
 * Mid's getting around, told apart: a pass, fuel, and train tickets or the garage, in place of the
 * one "Transport pass" a month, so that Car Costs has something of its own to read there.
 *
 * What it stood in for did not move: the days, the category and the month's total are the seed's
 * draws, so the budgets, the balances and the other profiles are what they were.
 *
 * Every payee is invented.
 */
import { describe, expect, it } from 'vitest'
import { carEntries, foundCosts, foundRows } from '../../../../../shared/carCosts/entries'
import { localDay, planExampleProfiles } from '../exampleSeed'
import type { PlannedTransaction } from '../exampleSeed'

const DAYS = [new Date(2026, 11, 22), new Date(2026, 11, 3), new Date(2026, 2, 31)]
// The car's loan is filed there too, an entry of its own.
const around = (rows: PlannedTransaction[]) =>
  rows.filter((r) => r.category === 'Transportation' && !r.installment)
const cents = (amount: number) => Math.round(amount * 100)
const byMonth = (rows: PlannedTransaction[]) => Map.groupBy(rows, (r) => r.date.slice(0, 7))

describe.each(DAYS.map((day) => [localDay(day), day] as const))('on %s', (_, day) => {
  const [low, mid, high] = planExampleProfiles(day)
  const months = [...byMonth(around(mid.transactions))].sort(([a], [b]) => (a < b ? -1 : 1))
  const split = months.slice(-24)

  it('has a pass at one price, fuel, and a third thing in each of the last 24 months', () => {
    for (const [month, rows] of split) {
      expect(rows, month).toHaveLength(3)
      expect(new Set(rows.map((r) => r.date)).size, month).toBe(1)
      expect(rows.map((r) => r.beneficiary).slice(0, 2)).toEqual([
        'Lanternway Transit',
        'Tidemark Petrol',
      ])
      expect(rows[0].amount).toBe(40)
      expect(rows.every((r) => r.amount > 0 && cents(r.amount) / 100 === r.amount)).toBe(true)
      // The draw it stands in for is a whole amount.
      expect(rows.reduce((sum, r) => sum + cents(r.amount), 0) % 100, month).toBe(0)
    }
    const fuel = split.map(([, rows]) => rows[1].amount)
    expect(new Set(fuel).size).toBeGreaterThan(12)
  })

  it('was at the garage in a few months only', () => {
    const garage = split.filter(([, rows]) => rows[2].beneficiary === 'Alderbrook Auto Service')
    expect(garage.length).toBeGreaterThan(0)
    expect(garage.length).toBeLessThanOrEqual(6)
  })

  it('leaves the months before, and the other two profiles, one entry a month', () => {
    for (const rows of [
      months.slice(0, -24),
      ...[low, high].map((p) => byMonth(around(p.transactions))),
    ]) {
      for (const [month, entries] of rows) {
        expect(
          entries.map((r) => `${r.description}, ${r.beneficiary}`),
          month
        ).toEqual(['Transport pass, Transportation'])
      }
    }
  })
})

it('gives Car Costs its fuel and its garage, and offers the pass and the trains to neither', () => {
  const [, mid] = planExampleProfiles(DAYS[0])
  const found = carEntries({
    today: '2026-12-22',
    currency: 'EUR',
    entries: around(mid.transactions).map((row, id) => ({ ...row, id, category_id: 1 })),
    categories: [{ id: 1, name: 'Transportation', type: 'expense', profile_id: 1 }],
    bills: [],
    payments: [],
    loanPayments: [],
    loans: [],
  })
  const rows = foundRows(found, [])
  const ticked = rows.filter((row) => row.tick).map((row) => [row.name, row.part])
  expect(ticked).toEqual([
    ['Tidemark Petrol', 'energy'],
    ['Alderbrook Auto Service', 'service'],
  ])
  const transit = rows.find((row) => row.doubt === 'transit')!
  expect([transit.payees, transit.tick]).toEqual([2, false])
  // A year of fuel an ordinary car could burn: 10,000 to 20,000 km at 6.5 litres and 1.56 a litre.
  const picks = rows.map((row) => ({
    from: row.from,
    id: row.id,
    part: row.tick ? row.part : null,
  }))
  const km = foundCosts(found, picks).running.energy!.cents / 100 / 1.56 / 0.065
  expect(km).toBeGreaterThan(10_000)
  expect(km).toBeLessThan(20_000)
})
