/**
 * What a loan row says of itself (ledgerWords.ts): which way the money went, from its role and its side.
 * A role its side denies (Lent, on money that came in) is not repeated: the row says the side, and its
 * note says what is wrong (shared/peopleLedger.ts).
 */
import { describe, expect, it } from 'vitest'
import { openAfter, whatHappened } from '../ledgerWords'
import type { PersonLedgerRow } from '../../../../../shared/peopleLedger'

const row = (over: Partial<PersonLedgerRow>): PersonLedgerRow => ({
  id: 1,
  date: '2026-05-01',
  description: 'Tickets',
  type: 'expense',
  amount: 10,
  currency: 'EUR',
  loan_role: null,
  source: 'loan',
  open_before: 0,
  open_after: 10,
  flag: null,
  ...over,
})

describe('which way the money went', () => {
  it.each([
    ['expense', 'lent', 'You lent'],
    ['income', 'borrowed', 'You borrowed'],
    ['expense', 'repaid', 'You repaid'],
    ['income', 'repaid', 'Repaid to you'],
    ['expense', null, 'Money out'],
    ['income', null, 'Money in'],
    ['income', 'lent', 'Money in'],
    ['expense', 'borrowed', 'Money out'],
  ] as const)('%s, %s: %s', (type, loan_role, says) => {
    expect(whatHappened(row({ type, loan_role }))).toBe(says)
  })

  it.each([
    ['household_transfer', 'expense', 'Household transfer to them'],
    ['household_transfer', 'income', 'Household transfer to you'],
    ['forgiven', 'expense', 'Forgiven'],
  ] as const)('%s, %s: %s', (source, type, says) => {
    expect(whatHappened(row({ source, type }))).toBe(says)
  })
})

describe('what was open after it', () => {
  it.each([
    [80, 'EUR', 'After: owes you €80.00'],
    [-20, 'USD', 'After: you owe $20.00'],
    [0, 'EUR', 'After: settled'],
    // A leftover smaller than a cent is nothing.
    [-0.004, 'EUR', 'After: settled'],
  ])('%s %s: %s', (open_after, currency, says) => {
    expect(openAfter(row({ open_after, currency }))).toBe(says)
  })
})
