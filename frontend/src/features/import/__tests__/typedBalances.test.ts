/**
 * The starting balances typed in an import's account rows: sent as an amount field reads them, and
 * those an earlier import kept opened as the amounts that import read them as.
 */
import { describe, expect, it } from 'vitest'
import { keptBalances, sentBalances } from '../typedBalances'

describe('a typed starting balance', () => {
  it('goes as the amount field reads it where the import would read it otherwise', () => {
    expect(
      sentBalances({ A: '1.150', B: '1,150', C: '1.150,50', D: '250.00', E: 'abc', F: '' })
    ).toEqual({ A: '1150', B: '1150', C: '1.150,50', D: '250.00', E: 'abc', F: '' })
  })

  it('kept by an earlier import, opens as the amount that import read', () => {
    expect(keptBalances({ A: '1.150', B: '1.150,50', C: '250.00', D: 'abc' })).toEqual({
      A: '1.15',
      B: '1.150,50',
      C: '250.00',
      D: 'abc',
    })
  })
})
