import { describe, expect, it } from 'vitest'
import { computeRentBuy, DEFAULT_RENT_BUY_INPUT, niceMax, signedAxis } from '../calcHelpers'
import type { RentBuyInput } from '../calcHelpers'

/**
 * A cash purchase with only property tax, so every figure is checkable by hand:
 * the owner pays 1,000 a year, the renter pays 6,000 a year and invests the difference
 * (-5,000 a year, a withdrawal) on top of the 100,000 down payment.
 */
const CASH_BUY: RentBuyInput = {
  rentMonthly: 500,
  rentIncrease: 0,
  investReturn: 10,
  appreciation: 0,
  horizon: 2,
  homePrice: 100000,
  downPayment: 100000,
  loanTerm: 30,
  interestRate: 4,
  propertyTax: 1000,
  insurance: 0,
  maintenance: 0,
  hoa: 0,
}

describe('computeRentBuy compares wealth at the horizon', () => {
  it('renting wins when the invested difference outgrows a home that does not appreciate', () => {
    const res = computeRentBuy(CASH_BUY)
    // Year 1: 100,000 * 1.10 - 5,000 = 105,000. Year 2: 105,000 * 1.10 - 5,000 = 110,500.
    expect(res.rows[0]!.rentInvestmentValue).toBeCloseTo(105000, 6)
    expect(res.last.rentInvestmentValue).toBeCloseTo(110500, 6)
    expect(res.last.homeValue).toBeCloseTo(100000, 6)
    expect(res.last.buyEquity).toBeCloseTo(100000, 6)
    expect(res.winner).toBe('rent')
    expect(res.savings).toBeCloseTo(10500, 6)
    expect(res.breakEvenYear).toBeNull()
  })

  it('buying wins when the home appreciates faster than the renter can invest', () => {
    const res = computeRentBuy({ ...CASH_BUY, appreciation: 10 })
    // Home: 110,000 after year 1, 121,000 after year 2.
    expect(res.rows[0]!.homeValue).toBeCloseTo(110000, 6)
    expect(res.last.buyEquity).toBeCloseTo(121000, 6)
    expect(res.winner).toBe('buy')
    expect(res.savings).toBeCloseTo(10500, 6)
    expect(res.breakEvenYear).toBe(1)
  })

  it('the invest-return input can change the verdict', () => {
    // Home after 2 years at 5%: 110,250.
    const investing = computeRentBuy({ ...CASH_BUY, appreciation: 5, investReturn: 10 })
    expect(investing.winner).toBe('rent')
    expect(investing.savings).toBeCloseTo(250, 6)

    // At 0% the renter's pot only shrinks: 100,000 - 5,000 - 5,000 = 90,000.
    const idle = computeRentBuy({ ...CASH_BUY, appreciation: 5, investReturn: 0 })
    expect(idle.last.rentInvestmentValue).toBeCloseTo(90000, 6)
    expect(idle.winner).toBe('buy')
    expect(idle.savings).toBeCloseTo(20250, 6)
  })

  it('net cost is cash paid minus wealth, so it agrees with the verdict and can go negative', () => {
    const res = computeRentBuy(CASH_BUY)
    // Both sides have paid the same cash: the down payment plus 2,000 of owner costs.
    // Renter: 102,000 - 110,500 = -8,500 (the investments earned more than the rent cost).
    expect(res.last.rentNetCost).toBeCloseTo(-8500, 6)
    expect(res.last.buyNetCost).toBeCloseTo(2000, 6)
    expect(res.last.rentNetCost - res.last.buyNetCost).toBeCloseTo(
      res.last.buyEquity - res.last.rentInvestmentValue,
      6
    )
  })

  it('a falling home price leaves negative equity instead of zero', () => {
    const res = computeRentBuy({
      ...CASH_BUY,
      downPayment: 0,
      interestRate: 0,
      loanTerm: 30,
      appreciation: -50,
      horizon: 1,
    })
    // Interest-free loan: 100,000 / 360 a month, 3,333.33 repaid in year 1.
    expect(res.monthlyPayment).toBeCloseTo(100000 / 360, 6)
    expect(res.last.loanBalance).toBeCloseTo(100000 - 100000 / 30, 4)
    expect(res.last.homeValue).toBeCloseTo(50000, 6)
    expect(res.last.buyEquity).toBeCloseTo(50000 - (100000 - 100000 / 30), 4)
    expect(res.last.buyEquity).toBeLessThan(0)
    expect(res.winner).toBe('rent')
  })

  it('a negative investment return shrinks the renter pot instead of counting as 0%', () => {
    const res = computeRentBuy({ ...CASH_BUY, investReturn: -10, horizon: 1 })
    // 100,000 * 0.90 - 5,000 = 85,000.
    expect(res.last.rentInvestmentValue).toBeCloseTo(85000, 6)
  })

  it('the renter invests what the owner pays above rent', () => {
    const res = computeRentBuy({
      ...CASH_BUY,
      rentMonthly: 0,
      investReturn: 0,
      propertyTax: 12000,
      horizon: 1,
    })
    // The owner pays 12,000 and the renter nothing, so the renter banks 12,000.
    expect(res.last.rentInvestmentValue).toBeCloseTo(112000, 6)
    expect(res.winner).toBe('rent')
  })

  it('treats a missing appreciation as 0% and keeps the horizon within 1 to 50 years', () => {
    const { appreciation: _omit, ...noAppreciation } = CASH_BUY
    const res = computeRentBuy({ ...noAppreciation, horizon: 500 } as RentBuyInput)
    expect(res.rows).toHaveLength(50)
    expect(res.last.homeValue).toBeCloseTo(100000, 6)
    expect(computeRentBuy({ ...CASH_BUY, horizon: 0 }).rows).toHaveLength(30)
    expect(computeRentBuy({ ...CASH_BUY, horizon: -3 }).rows).toHaveLength(1)
  })

  it('survives a zero-price, zero-rent profile without NaN', () => {
    const res = computeRentBuy({
      ...CASH_BUY,
      rentMonthly: 0,
      homePrice: 0,
      downPayment: 0,
      propertyTax: 0,
    })
    for (const value of Object.values(res.last)) expect(Number.isFinite(value)).toBe(true)
    expect(res.savings).toBe(0)
  })

  it('the defaults include a 3% home appreciation rate', () => {
    expect(DEFAULT_RENT_BUY_INPUT.appreciation).toBe(3)
    // At 3% appreciation against a 7% return the default case is close; at 4% buying wins.
    const res = computeRentBuy({ ...DEFAULT_RENT_BUY_INPUT, appreciation: 4 })
    expect(res.winner).toBe('buy')
    expect(res.breakEvenYear).not.toBeNull()
  })

  it('break-even is when buying moves ahead for good, not a lead renting later overturns', () => {
    // Defaults: the owner is a hair ahead in year 1, then the renter's pot overtakes the home.
    const res = computeRentBuy(DEFAULT_RENT_BUY_INPUT)
    expect(res.rows[0]!.buyEquity).toBeGreaterThan(res.rows[0]!.rentInvestmentValue)
    expect(res.winner).toBe('rent')
    expect(res.breakEvenYear).toBeNull()

    const later = computeRentBuy({
      ...CASH_BUY,
      appreciation: 5,
      investReturn: 10,
      rentIncrease: 40,
      horizon: 6,
    })
    const firstAhead = later.rows.findIndex((r) => r.buyEquity > r.rentInvestmentValue)
    expect(later.winner).toBe('buy')
    // Year 1 is a tie (105,000 each); rising rent puts buying ahead from year 2.
    expect(later.breakEvenYear).toBe(2)
    expect(firstAhead + 1).toBe(2)
    for (const row of later.rows.slice(firstAhead)) {
      expect(row.buyEquity).toBeGreaterThan(row.rentInvestmentValue)
    }
  })
})

describe('signedAxis', () => {
  it('matches niceMax exactly when nothing is negative', () => {
    const axis = signedAxis(0, 108000, 10000)
    const { step, yMax } = niceMax(108000, 10000)
    expect(axis).toEqual({ yMin: 0, yMax, step, ticks: [0, step, step * 2, step * 3, yMax] })
  })

  it('reaches below zero far enough to hold the lowest value, with a gridline at 0', () => {
    const axis = signedAxis(-8500, 110500, 10000)
    expect(axis.yMin).toBeLessThan(0)
    expect(axis.yMin).toBeLessThanOrEqual(-8500)
    expect(axis.yMax).toBeGreaterThanOrEqual(110500)
    expect(axis.ticks).toContain(0)
    expect(axis.ticks[0]).toBe(axis.yMin)
    expect(axis.ticks[axis.ticks.length - 1]).toBe(axis.yMax)
  })

  it('handles an all-negative series and non-finite input', () => {
    const axis = signedAxis(-50000, -1000, 1000)
    expect(axis.yMin).toBeLessThanOrEqual(-50000)
    expect(axis.yMax).toBeGreaterThan(0)
    expect(signedAxis(Number.NaN, Number.NaN).yMin).toBe(0)
  })
})
