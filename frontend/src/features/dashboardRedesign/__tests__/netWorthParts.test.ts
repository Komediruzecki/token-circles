/**
 * The line under net worth's change (netWorthParts.ts): only when there is something to say, in
 * whole euros, and what is left out always said. Invented amounts.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { netWorthLine } from '../netWorthParts'

const parts = (over: Partial<Parameters<typeof netWorthLine>[0] & object> = {}) => ({
  money: 45756.4,
  property: 0,
  loans: 0,
  leftOut: 0,
  unanswered: [],
  ...over,
})

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
})

describe("net worth's line", () => {
  it('says nothing for a figure that is money alone', () => {
    expect(netWorthLine(parts())).toBeNull()
    expect(netWorthLine(undefined)).toBeNull()
  })

  it('names what a loan not answered yet leaves out, and asks again', () => {
    expect(
      netWorthLine(
        parts({ leftOut: 172343.48, unanswered: [{ id: 1, name: 'A', owed: 1, profile_id: 1 }] })
      )
    ).toMatchObject({ text: 'Loans of €172,343 not counted', asks: true })
  })

  it('says a loan left out on purpose without asking', () => {
    expect(netWorthLine(parts({ leftOut: 2333.73 }))).toMatchObject({
      text: 'Loans of €2,334 not counted',
      asks: false,
    })
  })

  it('names the property and the loans, in whole euros', () => {
    expect(netWorthLine(parts({ property: 230000, loans: 172343.48 }))?.text).toBe(
      'Property €230,000 \u00b7 Loans \u2212€172,343'
    )
    expect(netWorthLine(parts({ loans: 172343.48 }))?.text).toBe('Loans \u2212€172,343')
    expect(netWorthLine(parts({ property: 230000 }))?.text).toBe('Property €230,000')
  })

  it('says "Loans of" whenever no loan piece stands before what is left out', () => {
    expect(netWorthLine(parts({ property: 230000, leftOut: 172343.48 }))?.text).toBe(
      'Property €230,000 \u00b7 Loans of €172,343 not counted'
    )
  })

  it('keeps each piece whole, for a long line to break between them', () => {
    expect(
      netWorthLine(parts({ property: 230000, loans: 170009.75, leftOut: 105000 }))?.pieces
    ).toEqual(['Property €230,000', 'Loans \u2212€170,010', '€105,000 not counted'])
  })

  it('keeps saying what is left out beside what counts', () => {
    expect(netWorthLine(parts({ loans: 150000, leftOut: 2333.73 }))?.text).toBe(
      'Loans \u2212€150,000 \u00b7 €2,334 not counted'
    )
  })
})

describe('what a loan owes, written', () => {
  it('has a minus, and none when nothing is owed', async () => {
    const { owedText } = await import('../netWorthParts')
    expect(owedText(2333.73, true)).toBe('\u2212€2,333.73')
    expect(owedText(0, true)).toBe('€0.00')
    expect(owedText(0.004, true)).toBe('€0.00')
  })
})
