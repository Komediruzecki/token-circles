/**
 * The example month: every figure the first visit shows is a sum of its rows, and the car's are the
 * ones Car costs works out.
 */
import { describe, expect, it } from 'vitest'
import { carReadings } from '../../../../../shared/carCosts/model'
import { carFromPlan, emptyCarPlan } from '../../../../../shared/carCosts/plan'
import { otherCar, PAY_RULES } from '../../../../../shared/carCosts/whatIf'
import {
  BILLS,
  BILLS_A_MONTH,
  BILLS_A_YEAR,
  budgetsOn,
  CAR_PRICE,
  carCost,
  carShare,
  dateOf,
  DAYS,
  KEPT,
  leftADay,
  leftOn,
  nextBill,
  PAY,
  PAYMENTS,
  spentBy,
} from '../month'

/** As the ring writes it: to the whole euro. */
const euros = (cents: number) => Math.round(cents / 100)

describe('the example month', () => {
  it('pays one thing a day at most, in the order of its days', () => {
    const days = PAYMENTS.map(({ day }) => day)
    expect(days).toEqual([...new Set(days)].sort((a, b) => a - b))
    expect(Math.min(...days)).toBe(1)
    expect(Math.max(...days)).toBe(DAYS)
  })

  it('keeps €606 of €2,400', () => {
    expect(spentBy(DAYS) + leftOn(DAYS)).toBe(PAY)
    expect(euros(leftOn(DAYS))).toBe(606)
    expect(KEPT.at(-1)).toEqual({ month: 1, cents: leftOn(DAYS) })
  })

  it('has spent what its rows say by any day, and nothing of a day to come', () => {
    expect(spentBy(1)).toBe(720_00)
    expect(spentBy(1.9)).toBe(720_00)
    expect(spentBy(2)).toBe(774_20)
    expect(spentBy(7)).toBe(spentBy(6))
  })

  it('leaves €1,024 on the 18th, €78 a day, never rounded up', () => {
    expect(euros(leftOn(18))).toBe(1_024)
    expect(leftADay(18)).toBe(78_00)
    expect(leftADay(18) * (DAYS - 18)).toBeLessThanOrEqual(leftOn(18))
  })

  it('adds its eight bills up to €934 a month and €11,208 a year', () => {
    expect(BILLS).toHaveLength(8)
    expect(BILLS_A_MONTH).toBe(934_00)
    expect(BILLS_A_YEAR).toBe(11_208_00)
  })

  it('has the internet bill next on the day its mail comes', () => {
    expect(nextBill(9)).toMatchObject({ name: 'internet', day: 10 })
    expect(nextBill(24)).toBeUndefined()
  })

  it('measures every budget against the rows that belong to it', () => {
    expect(budgetsOn(18)).toEqual([
      { key: 'bills', limit: 934_00, spent: 880_00 },
      { key: 'groceries', limit: 420_00, spent: 273_85 },
      { key: 'transport', limit: 130_00, spent: 66_00 },
      { key: 'eatingOut', limit: 120_00, spent: 54_40 },
    ])
  })

  it('writes its days as dates of one month', () => {
    expect(dateOf(1)).toBe('2026-01-01')
    expect(dateOf(DAYS)).toBe('2026-01-31')
  })
})

describe("the example's car", () => {
  /** What Car costs answers for another car of that price with nothing else typed. */
  function worked(price: number): number {
    const today = '2026-01-23'
    const empty = emptyCarPlan()
    const plan = {
      ...empty,
      whatIf: { ...empty.whatIf, another: { ...empty.whatIf.another, price } },
    }
    const car = carFromPlan(empty, today, 'EUR')
    const bought = otherCar('another', { plan, car, today, currency: 'EUR' })
    return carReadings(bought.car).costs / 1200
  }

  it('costs what Car costs says, to the euro, at every step of the slider', () => {
    for (let price = CAR_PRICE.least; price <= CAR_PRICE.most; price += CAR_PRICE.step)
      expect(Math.abs(carCost(price) / 100 - worked(price)), `€${price}`).toBeLessThanOrEqual(1)
  })

  it('stays within its prices', () => {
    expect(carCost(0)).toBe(carCost(CAR_PRICE.least))
    expect(carCost(99_000)).toBe(carCost(CAR_PRICE.most))
  })

  it('answers by the same 15 and 20 percent as Car costs', () => {
    expect(PAY_RULES.slice(1).map(({ percent }) => percent)).toEqual([15, 20])
    expect(carShare(carCost(9_000))).toMatchObject({ answer: 'yes' })
    expect(carShare(carCost(9_000)).percent).toBeCloseTo(12.7, 1)
    expect(carShare(PAY * 0.15).answer).toBe('just')
    expect(carShare(PAY * 0.2).answer).toBe('just')
    expect(carShare(PAY * 0.2 + 1).answer).toBe('no')
  })
})
