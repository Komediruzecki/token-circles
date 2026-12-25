/**
 * A day's sum on the Bill Calendar. On a phone a day holds five or six characters, and sums in the
 * thousands were all rounded: €1,450 of rent read "€1k". Invented sums.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { showCurrency } from '../../../core/shownCurrency'
import { dayMoney } from '../dayMoney'

const read = (sum: number) => [6, 5].map((room) => dayMoney(sum, room))

beforeEach(() => {
  showCurrency('EUR')
})

describe("a day's sum", () => {
  it('is whole where there is room', () => {
    expect(dayMoney(1234567, Infinity)).toBe('€1,234,567')
  })

  it('leaves out its currency before it is rounded', () => {
    expect(read(86)).toEqual(['€86', '€86'])
    expect(read(1450)).toEqual(['€1,450', '1,450'])
    expect(read(12400)).toEqual(['12,400', '€12k'])
    expect(read(125400)).toEqual(['€125k', '€125k'])
  })

  it('does the same for a currency written as letters, and for one that counts in millions', () => {
    showCurrency('CHF')
    expect(read(86)).toEqual(['CHF\u00a086', '86'])
    expect(read(1450)).toEqual(['1,450', '1,450'])
    expect(read(12400)).toEqual(['12,400', '12k'])
    showCurrency('IDR')
    expect(read(3500000)).toEqual(['3.50M', '3.50M'])
  })
})
