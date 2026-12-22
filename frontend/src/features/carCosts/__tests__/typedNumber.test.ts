/** Numbers as people write them, read by the Car Costs fields. */
import { describe, expect, it } from 'vitest'
import { readTyped, writeNumber } from '../typedNumber'

describe('a typed number', () => {
  it.each([
    ['12000', 12000],
    ['12,000', 12000],
    ['12.000', 12000],
    ['12 000', 12000],
    ["12'000", 12000],
    ['1.250.000', 1250000],
    ['1,250,000.50', 1250000.5],
    ['1.250.000,50', 1250000.5],
    ['9,50', 9.5],
    ['9.5', 9.5],
    ['0,5', 0.5],
    ['€1,234.50', 1234.5],
    ['12,000 km', 12000],
    ['5.4%', 5.4],
    ['-3', -3],
  ])('reads %s as an amount of %s', (text, value) => {
    expect(readTyped(text, 2)).toBe(value)
  })

  it('reads three decimals where a price has them, and thousands where nothing does', () => {
    expect(readTyped('1,559', 4)).toBeCloseTo(1.559, 10)
    expect(readTyped('1,559', 2)).toBe(1559)
    // Nobody groups a thousand after a zero.
    expect(readTyped('0,125', 2)).toBe(0.125)
  })

  it('is nothing when the field is empty, and stays the text when it is no number', () => {
    expect(readTyped('', 2)).toBeNull()
    expect(readTyped('  ', 2)).toBeNull()
    for (const text of ['a lot', '€', '.', '12-5', '1.2.3e4', '12a5']) {
      expect(readTyped(text, 2)).toBe(text)
    }
  })

  it('is written with its thousands and no decimals it does not have', () => {
    expect(writeNumber(12000)).toBe('12,000')
    expect(writeNumber(6.5, 2)).toBe('6.5')
  })
})
