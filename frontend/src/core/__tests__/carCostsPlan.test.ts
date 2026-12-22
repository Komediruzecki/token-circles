/**
 * What the Car Costs page saves (shared/carCosts/plan.ts): the checks both runtimes and the page run,
 * and how a stored row is read back.
 */
import { describe, expect, it } from 'vitest'
import { carReadings } from '../../../../shared/carCosts/model'
import {
  CAR_COSTS_MESSAGES as M,
  carFromPlan,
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
    const { whatIf, ...car } = emptyCarPlan()
    expect(Object.values(car).filter((value) => value !== null)).toEqual(['', {}, []])
    const { cheaper, electric, another, ...rest } = whatIf
    for (const typed of [rest, cheaper, electric, another]) {
      expect(new Set(Object.values(typed))).toEqual(new Set([null]))
    }
    expect(stored({ worth: '9500.50', kmPerYear: '12000', name: '  Hatchback ' })).toEqual({
      ...emptyCarPlan(),
      worth: 9500.5,
      worthOn: TODAY,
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

describe('what is typed on What if and Afford', () => {
  /** `{ cheaper: { price: 1 } }` for "cheaper.price" and 1. */
  const typed = (path: string, value: unknown) => {
    const [key, inner] = path.split('.')
    return { whatIf: { [key]: inner ? { [inner]: value } : value } }
  }

  it.each([
    ['passes', 0],
    ['passes', 10],
    ['passCity', 'rijeka'],
    ['passPrice', 0],
    ['taxiKm', 2000],
    ['taxiStart', 0],
    ['rentDays', 31],
    ['lessKm', 100],
    ['pay', 0.01],
    ['cheaper.price', 0.01],
    ['cheaper.registeredYear', 2026],
    ['electric.use', 100],
    ['electric.energyPrice', 0.1816],
    ['another.down', 0],
    ['another.loanYears', 1],
    ['another.loanYears', 10],
    ['another.loanRate', 0],
    ['another.insurance', 0],
  ])('takes %s at %s', (path, value) => {
    expect(refusals(typed(path, value))).toEqual({})
    const [key, inner] = path.split('.') as ['passes', string | undefined]
    const { whatIf } = stored(typed(path, value))
    expect(inner ? (whatIf[key] as unknown as Record<string, unknown>)[inner] : whatIf[key]).toBe(
      value
    )
  })

  it.each([
    ['passes', 11, M.times],
    ['passes', 0.5, M.times],
    ['passCity', 'atlantis', M.passCity],
    ['passPrice', -1, M.cost],
    ['taxiKm', 2001, M.times],
    ['rentDays', 32, M.times],
    ['lessKm', 99, M.kmPerYear],
    ['pay', 0, M.pay],
    ['cheaper.price', 0, M.price],
    ['cheaper.registeredYear', 2027, M.registeredYear],
    ['electric.use', 0, M.use],
    ['electric.energyPrice', 1.55555, M.energyPrice],
    ['another.kmPerYear', 99, M.kmPerYear],
    ['another.down', -1, M.down],
    ['another.loanYears', 0, M.loanYears],
    ['another.loanYears', 11, M.loanYears],
    ['another.loanYears', 1.5, M.loanYears],
    ['another.loanRate', 51, M.owedRate],
    ['another.insurance', -1, M.cost],
  ])('refuses %s at %s, at its own field', (path, value, words) => {
    expect(refusals(typed(path, value))).toEqual({ [`whatIf.${path}`]: words })
  })
})

describe('a stored row', () => {
  const car = { ...emptyCarPlan(), name: 'Estate', worth: 21000, worthOn: '2026-12-01' }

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

describe('a debt typed on a day', () => {
  const debt = { amount: 2000, rate: 5, months: 8, on: '2026-12-22' }
  /** The debt as someone reads it on `day`. */
  const on = (day: string, typed: Record<string, unknown> = debt) =>
    savedCarCosts({ cars: [{ owed: typed }] }, day).cars[0].owed
  const paid = (day: string) => carFromPlan({ ...emptyCarPlan(), owed: debt }, day, 'EUR')

  it('stands as typed until its first payment, a month later', () => {
    expect(on('2026-12-22')).toEqual(debt)
    expect(on('2027-01-21')).toEqual(debt)
    expect(on('2027-01-22')).toMatchObject({ months: 7, on: '2027-01-22' })
  })

  it('has its payments behind it as time goes by', () => {
    const july = on('2027-07-02')!
    expect(july).toMatchObject({ rate: 5, months: 2, on: '2027-06-22' })
    // Two of eight payments of €254.70: a quarter of the debt, near enough.
    expect(july.amount).toBeGreaterThan(500)
    expect(july.amount).toBeLessThan(510)
    expect(on('2027-08-21')!.months).toBe(1)
  })

  it('is over after the last one', () => {
    expect(on('2027-08-22')).toBeNull()
    expect(on('2028-01-02')).toBeNull()
  })

  it('reads the same however often it was read and saved on the way', () => {
    let owed: Record<string, unknown> = debt
    for (const day of ['2027-01-05', '2027-01-25', '2027-02-14', '2027-04-30', '2027-06-21']) {
      owed = { ...on(day, owed)! }
    }
    const once = on('2027-07-02')!
    const often = on('2027-07-02', owed)!
    expect(often).toMatchObject({ months: once.months, on: once.on })
    expect(often.amount).toBeCloseTo(once.amount, 1)
  })

  it('is worked out from that day, not from today', () => {
    expect(paid('2026-12-22').debt).toHaveLength(8)
    const july = paid('2027-07-02')
    expect(july.debt).toHaveLength(2)
    expect(july.owed).toBe(Math.round(on('2027-07-02')!.amount * 100))
    expect(july.debt.reduce((sum, month) => sum + month.principal, 0)).toBe(july.owed)
    expect(carReadings(july).kept).toBe(july.owed)
    expect(paid('2028-01-02')).toMatchObject({ owed: 0, debt: [] })
  })

  it('counts a day that has not come yet, or none, as today', () => {
    for (const day of ['2027-03-01', null, '']) {
      expect(stored({ owed: { ...debt, on: day } }).owed).toEqual(debt)
    }
    expect(refusals({ owed: { ...debt, on: '2026-13-01' } })).toEqual({ 'owed.on': M.day })
    // A saved row with one still opens.
    expect(on('2026-12-22', { ...debt, on: 'soon' })).toEqual(debt)
  })
})

describe('what a car is worth, and the day someone said so', () => {
  it('keeps the day it was typed, and the number never moves', () => {
    expect(stored({ worth: 9500 })).toMatchObject({ worth: 9500, worthOn: TODAY })
    const later = savedCarCosts({ cars: [{ worth: 9500, worthOn: TODAY }] }, '2028-02-01')
    expect(later.cars[0]).toMatchObject({ worth: 9500, worthOn: TODAY })
  })

  it('has no day without a worth, and none ahead of today', () => {
    expect(stored({ worthOn: '2026-01-01' }).worthOn).toBeNull()
    expect(stored({ worth: 0, worthOn: '2027-01-01' }).worthOn).toBe(TODAY)
    expect(refusals({ worth: 0, worthOn: 'today' })).toEqual({ worthOn: M.day })
  })

  it.each([
    ['EUR', 8000],
    ['USD', 8700],
    ['GBP', 6800],
    ['KRW', 12_000_000],
  ])('is typically a round number in %s', (currency, worth) => {
    const { worth: usual } = carFromPlan(emptyCarPlan(), TODAY, currency)
    expect(usual / 100).toBe(worth)
  })
})
