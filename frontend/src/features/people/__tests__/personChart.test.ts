/**
 * What the balance chart in a person's open row draws (personChart.ts): one currency at a time,
 * the open ones first, a point per row at the balance after it, and a sentence that says so.
 * Invented rows and amounts.
 */
import { describe, expect, it } from 'vitest'
import {
  balanceKey,
  balancePoints,
  balanceSentence,
  ledgerCurrencies,
  rowsIn,
} from '../personChart'
import type { PersonLedgerRow } from '../../../../../shared/peopleLedger'

function row(over: Partial<PersonLedgerRow> & Pick<PersonLedgerRow, 'id'>): PersonLedgerRow {
  return {
    date: '2026-05-01',
    description: '',
    type: 'expense',
    amount: 10,
    currency: 'EUR',
    loan_role: 'lent',
    category_name: null,
    account_name: null,
    source: 'loan',
    open_before: 0,
    open_after: 10,
    flag: null,
    ...over,
  }
}

const ROWS = [
  row({ id: 1, date: '2026-03-02', currency: 'GBP', open_after: 15 }),
  row({ id: 2, date: '2026-03-04', currency: 'GBP', type: 'income', open_after: 0 }),
  row({ id: 3, date: '2026-04-10', description: 'Train tickets', open_after: 40 }),
  row({ id: 4, date: '2026-04-12', currency: 'USD', type: 'income', open_after: -20 }),
  row({ id: 5, date: '2026-05-01', description: 'Paid back', type: 'income', open_after: 25 }),
]

describe('personChart', () => {
  it('puts the open currencies first, the largest first, then the settled, the latest first', () => {
    const balances = [
      { currency: 'EUR', open: 25, open_local: 25 },
      { currency: 'USD', open: -20, open_local: -20 },
    ]
    expect(ledgerCurrencies(ROWS, balances)).toEqual(['EUR', 'USD', 'GBP'])
    expect(ledgerCurrencies(ROWS, [])).toEqual(['EUR', 'USD', 'GBP'])
    expect(ledgerCurrencies([], [])).toEqual([])
  })

  it('draws a point per row in the currency, at the balance after it', () => {
    expect(rowsIn(ROWS, 'EUR').map((r) => r.id)).toEqual([3, 5])
    expect(balancePoints(ROWS, 'EUR')).toEqual([
      { label: '10 Apr', value: 40, tooltipTitle: '10 Apr 2026, Train tickets' },
      { label: '1 May', value: 25, tooltipTitle: '1 May 2026, Paid back' },
    ])
    expect(balancePoints(ROWS, 'GBP')[0]).toEqual({
      label: '2 Mar',
      value: 15,
      tooltipTitle: '2 Mar 2026',
    })
  })

  it('says what it draws, over which days, and which side of zero is whose', () => {
    expect(balanceKey('Ana')).toBe('Above zero, Ana owes you. Below zero, you owe Ana.')
    expect(balanceSentence('Ana', 'EUR', ROWS)).toBe(
      'Your balance with Ana in EUR after each of the 2 rows, 10 Apr 2026 to 1 May 2026. Above zero, Ana owes you. Below zero, you owe Ana.'
    )
    expect(balanceSentence('Ana', 'USD', ROWS)).toBe(
      'Your balance with Ana in USD after its one row, on 12 Apr 2026. Above zero, Ana owes you. Below zero, you owe Ana.'
    )
  })
})
