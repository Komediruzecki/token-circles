/**
 * What the Car costs page saves (shared/carCosts/plan.ts): the checks both runtimes and the page run,
 * and how a stored row is read back.
 */
import { describe, expect, it } from 'vitest'
import {
  CAR_COSTS_MESSAGES as M,
  checkCarCosts,
  emptyCarPlan,
  MAX_CARS,
  savedCarCosts,
} from '../../../../shared/carCosts/plan'

const TODAY = '2026-12-22'

/** The refusals of one car, without the `cars.0.` in front. */
const refusals = (car: Record<string, unknown>, today = TODAY) => {
  const checked = checkCarCosts({ cars: [car] }, today)
  return checked.ok
    ? {}
    : Object.fromEntries(
        Object.entries(checked.fields).map(([field, words]) => [
          field.slice('cars.0.'.length),
          words,
        ])
      )
}

const stored = (car: Record<string, unknown>) => {
  const checked = checkCarCosts({ cars: [car] }, TODAY)
  if (!checked.ok) throw new Error(JSON.stringify(checked.fields))
  return checked.value.cars[0]
}

describe('a car that fits', () => {
  it('keeps what was typed and leaves the rest unset', () => {
    expect(stored({})).toEqual(emptyCarPlan())
    expect(Object.values(emptyCarPlan()).filter((value) => value !== null)).toEqual(['', {}])
    expect(stored({ worth: '9500.50', kmPerYear: '12000', name: '  Hatchback ' })).toEqual({
      ...emptyCarPlan(),
      worth: 9500.5,
      kmPerYear: 12000,
      name: 'Hatchback',
    })
  })

  it('tells a typed nothing from nothing typed', () => {
    expect(stored({ worth: 0 }).worth).toBe(0)
    expect(stored({ worth: '' }).worth).toBeNull()
    expect(stored({ depositRate: 0 }).depositRate).toBe(0)
    expect(stored({ costs: { tolls: { amount: 0, per: 'year' }, parking: null } }).costs).toEqual({
      tolls: { amount: 0, per: 'year' },
    })
  })

  it.each([
    ['worth', 0],
    ['worth', 999999999999.99],
    ['registeredYear', 1900],
    ['registeredYear', 2026],
    ['kmPerYear', 100],
    ['kmPerYear', 500000],
    ['use', 0.1],
    ['use', 100],
    ['energyPrice', 0.1816],
    ['engineCc', 50],
    ['powerKw', 2000],
    ['co2', 0],
    ['depositRate', 50],
  ])('takes %s at %s, an end of its range', (field, value) => {
    expect(refusals({ [field]: value })).toEqual({})
  })
})

describe('a car that does not', () => {
  it.each([
    ['worth', -0.01, M.worth],
    ['worth', 1e12, M.worth],
    ['worth', 'a lot', M.worth],
    ['worth', 9500.555, M.cents],
    ['registeredYear', 1899, M.registeredYear],
    ['registeredYear', 2027, M.registeredYear],
    ['registeredYear', 2018.5, M.registeredYear],
    ['kmPerYear', 99, M.kmPerYear],
    ['kmPerYear', 500001, M.kmPerYear],
    ['power', 'steam', M.power],
    ['use', 0, M.use],
    ['use', 6.555, M.cents],
    ['energyPrice', 0, M.energyPrice],
    ['energyPrice', 1.55555, M.energyPrice],
    ['engineCc', 49, M.engineCc],
    ['powerKw', 0, M.powerKw],
    ['co2', 1001, M.co2],
    ['depositRate', 50.01, M.depositRate],
    ['name', 'x'.repeat(41), M.name],
    ['name', 7, M.name],
  ])('is refused at %s for %s', (field, value, words) => {
    expect(refusals({ [field]: value })).toEqual({ [field]: words })
  })

  it('is not first registered after the person’s own year', () => {
    expect(refusals({ registeredYear: 2027 }, '2026-12-31')).not.toEqual({})
    expect(refusals({ registeredYear: 2027 }, '2027-01-01')).toEqual({})
  })

  it('needs the whole of a debt, and of a later worth', () => {
    expect(refusals({ owed: {} })).toEqual({
      'owed.amount': M.owedAmount,
      'owed.rate': M.owedRate,
      'owed.months': M.owedMonths,
    })
    expect(refusals({ owed: { amount: 0, rate: 51, months: 601 } })).toEqual({
      'owed.amount': M.owedAmount,
      'owed.rate': M.owedRate,
      'owed.months': M.owedMonths,
    })
    expect(refusals({ worth: 5000, later: { worth: 5000.01, years: 0 } })).toEqual({
      'later.worth': M.laterWorth,
      'later.years': M.laterYears,
    })
    // Without today's worth there is nothing to compare it with.
    expect(refusals({ later: { worth: 100, years: 5 } })).toEqual({ worth: M.worth })
    expect(refusals({ worth: 5000, later: { worth: 5000, years: 20 } })).toEqual({})
  })

  it('names the car and the cost it is about', () => {
    const checked = checkCarCosts(
      { cars: [{}, { costs: { tyres: { amount: -1, per: 'week' } } }] },
      TODAY
    )
    expect(checked).toEqual({
      ok: false,
      fields: { 'cars.1.costs.tyres.amount': M.cost, 'cars.1.costs.tyres.per': M.per },
    })
  })

  it('is refused with its list: not a list, or too long a one', () => {
    for (const body of [null, {}, { cars: {} }, { cars: Array(MAX_CARS + 1).fill({}) }]) {
      expect(checkCarCosts(body, TODAY)).toEqual({ ok: false, fields: { cars: M.cars } })
    }
    expect(checkCarCosts({ cars: Array(MAX_CARS).fill({}) }, TODAY).ok).toBe(true)
  })
})

describe('a stored row', () => {
  const car = { ...emptyCarPlan(), name: 'Estate', worth: 21000 }

  it('reads as JSON text and as an object', () => {
    expect(savedCarCosts({ cars: [car] }, TODAY)).toEqual({ cars: [car] })
    expect(savedCarCosts(JSON.stringify({ cars: [car] }), TODAY)).toEqual({ cars: [car] })
  })

  it('opens without what another version wrote and this one cannot read', () => {
    const row = { cars: [{ ...car, power: 'hydrogen', kmPerYear: -5, owed: { loan: 3 } }], v: 9 }
    expect(savedCarCosts(row, TODAY)).toEqual({ cars: [car] })
  })

  it.each([undefined, null, '', 'not json', '[]', 7, { cars: 'x' }])('has no cars in %s', (row) => {
    expect(savedCarCosts(row, TODAY)).toEqual({ cars: [] })
  })
})
