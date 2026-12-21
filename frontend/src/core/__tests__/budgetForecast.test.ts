/**
 * The month-end forecast (shared/budgetForecast.ts): spent so far, the bills still due, and the
 * pace of the rest, measured over at least seven days. One 120 shop on the 1st forecast 3,720
 * (120 a day for 31 days); over a week it is about a month of weekly shops.
 */
import { describe, expect, it } from 'vitest'
import { forecastSpending } from '../../../../shared/budgetForecast'

describe('the pace of spending no bill explains', () => {
  it.each([
    // day, forecast: 120 + 120 / max(day, 7) * (31 - day)
    [1, 634.29],
    [6, 548.57],
    [7, 531.43],
    [21, 177.14],
  ])('one 120 shop, read on day %i of 31, forecasts %f', (day, expected) => {
    const { projected } = forecastSpending({ spent: 120, day, daysInMonth: 31 })
    expect(projected).toBeCloseTo(expected, 2)
  })

  it('counts bills paid and bills still due once, at any day', () => {
    const { projected, settled } = forecastSpending({
      spent: 900,
      bills: { left: 0, paid: 900 },
      day: 1,
      daysInMonth: 31,
    })
    expect([projected, settled]).toEqual([900, true])
  })

  it('reads a category its bills explain to the cent as settled, whatever order they were added in', () => {
    // 0.1 + 0.2 is 0.30000000000000004: the charges and the bills add to the same cents.
    const { rest, settled } = forecastSpending({
      spent: 0.1 + 0.2,
      bills: { left: 0, paid: 0.3 },
      day: 10,
      daysInMonth: 30,
    })
    expect([rest, settled]).toEqual([0, true])
  })
})
