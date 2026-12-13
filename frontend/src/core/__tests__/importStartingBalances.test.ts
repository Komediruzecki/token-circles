/**
 * The starting balance and date an import gives an account the profile already has
 * (shared/importRowChecks.ts). Both runtimes read them here, so a date reaches the account the same
 * way on the Worker and in local-first. Every name and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { existingAccountStart, startingBalancesGiven } from '../../../../shared/importRowChecks'

const TODAY = '2026-12-13'
const unused = { startingBalance: 0, hasTransactions: false }

describe('the starting balances and dates an import gives', () => {
  it('reads each name without case or surrounding spaces, the first value given winning', () => {
    const given = startingBalancesGiven(
      { Everyday: '500', ' Pocket ': 200, Jar: '' },
      { everyday: '2026-01-31', JAR: ' 2026-03-01 ', jar: '2026-04-01', Spare: '2026-05-01' }
    )
    expect(Object.fromEntries(given)).toEqual({
      everyday: { name: 'Everyday', balance: '500', date: '2026-01-31' },
      pocket: { name: 'Pocket', balance: '200', date: '' },
      jar: { name: 'Jar', balance: '', date: '2026-03-01' },
      spare: { name: 'Spare', balance: '', date: '2026-05-01' },
    })
  })

  it('reads nothing from a value that is not names and values', () => {
    expect(startingBalancesGiven(null, ['2026-01-31']).size).toBe(0)
  })
})

describe('what an import writes to an account the profile already has', () => {
  it('gives an unused account the balance and the date given', () => {
    expect(existingAccountStart(unused, { balance: 500, date: '2026-01-31' }, TODAY)).toEqual({
      balance: 500,
      date: '2026-01-31',
    })
  })

  it('dates a balance given with no date on the import day, as before', () => {
    expect(existingAccountStart(unused, { balance: 500, date: '' }, TODAY)).toEqual({
      balance: 500,
      date: TODAY,
    })
  })

  it('gives an unused account a date that comes with no other balance', () => {
    expect(existingAccountStart(unused, { balance: null, date: '2026-03-01' }, TODAY)).toEqual({
      balance: 0,
      date: '2026-03-01',
    })
    const blank = { startingBalance: null, hasTransactions: false }
    expect(existingAccountStart(blank, { balance: 0, date: '2026-03-01' }, TODAY)).toEqual({
      balance: 0,
      date: '2026-03-01',
    })
  })

  it('writes nothing when neither is given', () => {
    expect(existingAccountStart(unused, { balance: null, date: '' }, TODAY)).toBeNull()
  })

  it('leaves an account in use as it is, and says so of a balance it does not take', () => {
    const held = { startingBalance: 100, hasTransactions: false }
    const busy = { startingBalance: 0, hasTransactions: true }
    expect(existingAccountStart(held, { balance: 250, date: '2026-01-31' }, TODAY)).toBe('keep')
    expect(existingAccountStart(busy, { balance: 250, date: '2026-01-31' }, TODAY)).toBe('keep')
    expect(existingAccountStart(held, { balance: 100, date: '2026-01-31' }, TODAY)).toBeNull()
    expect(existingAccountStart(held, { balance: null, date: '2026-01-31' }, TODAY)).toBeNull()
    expect(existingAccountStart(busy, { balance: null, date: '2026-01-31' }, TODAY)).toBeNull()
  })
})
