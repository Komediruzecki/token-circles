/**
 * The subscription scan leaves out money lent to or borrowed from people: a row filed under a
 * category that holds loans is on the People page's ledger already, so a monthly repayment to a
 * friend is never offered as a bill or a subscription. A bank loan tracked on Loans is not such a
 * category, so its monthly payment is still found. Every payee and amount here is invented.
 */
import { describe, expect, it } from 'vitest'
import { findRecurringPayments } from '../recurringPayments'
import { detectSubscriptions, matchMerchant } from '../subscriptionDetection'
import type { KindedCategory } from '../../../../shared/guidance/kinds'
import type { DetectableTransaction } from '../subscriptionDetection'

const TODAY = '2026-07-16'
const TODAY_MS = Date.parse(`${TODAY}T00:00:00Z`)

const FRIEND = 'Mira Beispiel'
const BANK = 'Musterbank Kreditservice'

const CATEGORIES: Array<KindedCategory & { holds_loans?: boolean | number }> = [
  { id: 1, name: 'Housing', type: 'expense', kind: 'housing', parent_id: null },
  // A loan category, as the People ledger makes one: holds_loans keeps exclude_from_totals on.
  { id: 2, name: 'Loans', type: 'expense', kind: null, parent_id: null, holds_loans: 1 },
  { id: 3, name: 'Lent out', type: 'expense', kind: null, parent_id: null, holds_loans: true },
  // A bank loan's payments are filed under an ordinary category; the loan itself is on Loans.
  { id: 4, name: 'Mortgage', type: 'expense', kind: 'debt', parent_id: null },
]

const MONTHS = ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01']

function paid(payee: string, amount: number, date: string, categoryId: number) {
  return {
    beneficiary: payee,
    description: `SEPA-UEBERWEISUNG ${date.replaceAll('-', '')}`,
    amount: -amount,
    date,
    type: 'expense',
    currency: 'EUR',
    category_id: categoryId,
  } satisfies DetectableTransaction
}

function detect(transactions: DetectableTransaction[]) {
  return detectSubscriptions(transactions, [], { today: TODAY, categories: CATEGORIES })
}

describe('the payees here', () => {
  it('match no name in the catalogue or the brand registry', () => {
    for (const payee of [FRIEND, BANK]) expect(matchMerchant(payee), payee).toBeNull()
  })
})

describe('a monthly repayment to a friend', () => {
  it('filed under a loan category, is not a scan candidate', () => {
    const rows = MONTHS.map((d) => paid(FRIEND, 150, d, 2))
    expect(detect(rows)).toEqual([])
    expect(findRecurringPayments(rows, [], { todayMs: TODAY_MS, categories: CATEGORIES })).toEqual(
      []
    )
  })

  it('under any loan category, holds_loans stored as true or as 1', () => {
    expect(detect(MONTHS.map((d) => paid(FRIEND, 150, d, 3)))).toEqual([])
  })

  it('filed under an ordinary category, is still found: the loan category is what leaves it out', () => {
    const found = detect(MONTHS.map((d) => paid(FRIEND, 150, d, 1)))
    expect(found.map((f) => [f.name, f.frequency, f.occurrences])).toEqual([[FRIEND, 'monthly', 4]])
  })

  it('leaves the rest of the scan alone: the friend is left out, the rent beside it is found', () => {
    const found = detect([
      ...MONTHS.map((d) => paid(FRIEND, 150, d, 2)),
      ...MONTHS.map((d) => paid('Hausverwaltung Muster GmbH', 900, d, 1)),
    ])
    expect(found.map((f) => f.name)).toEqual(['Hausverwaltung Muster GmbH'])
  })
})

describe('a named charge filed under a loan category', () => {
  it('is not proposed either: a friend paid back for a shared plan is a loan row, not a plan', () => {
    const rows = MONTHS.map((d) => ({ ...paid(FRIEND, 17.99, d, 2), description: 'Netflix' }))
    expect(matchMerchant('Netflix')).not.toBeNull()
    expect(detect(rows)).toEqual([])
    // The same charges under an ordinary category are Netflix, so the loan category decides.
    const plain = rows.map((r) => ({ ...r, category_id: 1 }))
    expect(detect(plain).map((f) => f.name)).toEqual(['Netflix'])
  })
})

describe('a bank loan tracked on Loans', () => {
  it('keeps its monthly payment a scan candidate, a bill', () => {
    const found = detect(MONTHS.map((d) => paid(BANK, 842.17, d, 4)))
    expect(found.map((f) => [f.name, f.billType, f.frequency])).toEqual([[BANK, 'bill', 'monthly']])
  })
})

describe('a transfer', () => {
  it('is still left out, by its type and by a transfer category', () => {
    const cats = [...CATEGORIES, { id: 8, name: 'Transfers', type: 'expense', parent_id: null }]
    const byType = MONTHS.map((d) => ({ ...paid(FRIEND, 150, d, 1), type: 'transfer' }))
    const byCategory = MONTHS.map((d) => paid(FRIEND, 150, d, 8))
    expect(detectSubscriptions(byType, [], { today: TODAY, categories: cats })).toEqual([])
    expect(detectSubscriptions(byCategory, [], { today: TODAY, categories: cats })).toEqual([])
  })
})
