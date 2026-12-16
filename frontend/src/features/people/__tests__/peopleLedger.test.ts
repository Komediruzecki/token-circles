/**
 * Pure unit tests for shared/peopleLedger.ts:
 * running per-currency balance, role inference, role-disagreement flags,
 * person name folding, category name picking, person extraction, and net-worth aggregation.
 */
import { describe, expect, it } from 'vitest'
import {
  assignChronologicalLoanRoles,
  checkPersonCreate,
  computePeopleLoansNetWorth,
  computePeopleSummary,
  computePersonRowLedger,
  extractLoanPersonName,
  formatPersonBalancePhrase,
  inferLoanRole,
  personNameKey,
  pickLoanCategoryName,
  validateTransactionLoanFields,
} from '../../../../../shared/peopleLedger'

describe('shared/peopleLedger', () => {
  it('folds person names trimmed and case-insensitively', () => {
    expect(personNameKey('  Ana  ')).toBe('ana')
    expect(personNameKey('ANA')).toBe('ana')
  })

  it('picks non-clashing default loan category names without touching existing categories', () => {
    expect(pickLoanCategoryName(['Groceries', 'Rent'])).toBe('Borrowed')
    expect(pickLoanCategoryName(['Borrowed', 'Groceries'])).toBe('Loans')
    expect(pickLoanCategoryName(['borrowed', 'LOANS'])).toBe('Loans (household)')
    expect(pickLoanCategoryName(['Borrowed', 'Loans', 'Loans (household)'])).toBe('Loans (2)')
  })

  it('computes running balances per currency and flags role disagreements without rewriting roles', () => {
    const ledger = computePersonRowLedger(
      [
        {
          id: 1,
          date: '2026-05-01',
          description: 'Lent',
          type: 'expense',
          amount: 100,
          currency: 'EUR',
          loan_role: 'lent',
        },
        {
          id: 2,
          date: '2026-05-02',
          description: 'Repaid part 1',
          type: 'income',
          amount: 60,
          currency: 'EUR',
          loan_role: 'repaid',
        },
        {
          id: 3,
          date: '2026-05-02',
          description: 'Repaid part 2',
          type: 'income',
          amount: 40,
          currency: 'EUR',
          loan_role: 'repaid',
        },
        {
          id: 4,
          date: '2026-05-03',
          description: 'Extra 10 marked repaid',
          type: 'income',
          amount: 10,
          currency: 'EUR',
          loan_role: 'repaid',
        },
      ],
      'Ana',
      'EUR'
    )

    expect(ledger.rows.map((r) => r.open_after)).toEqual([100, 40, 0, -10])
    expect(ledger.rows[0]!.flag).toBeNull()
    expect(ledger.rows[1]!.flag).toBeNull()
    expect(ledger.rows[2]!.flag).toBeNull()
    expect(ledger.rows[3]!.loan_role).toBe('repaid')
    expect(ledger.rows[3]!.flag).toContain('nothing was open with Ana')
    expect(ledger.flag_count).toBe(1)
    expect(ledger.balances).toEqual([expect.objectContaining({ currency: 'EUR', open: -10 })])
  })

  it('infers chronological roles against prior open balances per currency', () => {
    expect(inferLoanRole('expense', 0)).toBe('lent')
    expect(inferLoanRole('expense', -50)).toBe('repaid')
    expect(inferLoanRole('income', 0)).toBe('borrowed')
    expect(inferLoanRole('income', 80)).toBe('repaid')

    const roles = assignChronologicalLoanRoles(
      [{ id: 1, date: '2026-05-01', type: 'expense', amount: 100, currency: 'EUR' }],
      [
        { id: 2, date: '2026-05-02', type: 'income', amount: 60, currency: 'EUR' },
        { id: 3, date: '2026-05-03', type: 'income', amount: 40, currency: 'EUR' },
        { id: 4, date: '2026-05-04', type: 'income', amount: 25, currency: 'EUR' },
      ],
      'EUR'
    )
    expect(roles.get(2)).toBe('repaid')
    expect(roles.get(3)).toBe('repaid')
    expect(roles.get(4)).toBe('borrowed')
  })

  it('extracts person names from explicit column, then beneficiary/payor by direction, else null', () => {
    expect(
      extractLoanPersonName({ type: 'expense', person: 'Nora', beneficiary: 'Other', payor: '' })
    ).toBe('Nora')
    expect(extractLoanPersonName({ type: 'expense', beneficiary: 'Ana', payor: 'Me' })).toBe('Ana')
    expect(extractLoanPersonName({ type: 'income', beneficiary: 'Me', payor: 'Ben' })).toBe('Ben')
    expect(extractLoanPersonName({ type: 'income', beneficiary: 'Fallback', payor: '' })).toBe(
      'Fallback'
    )
    expect(extractLoanPersonName({ type: 'expense', beneficiary: '', payor: '' })).toBeNull()
  })

  it('validates transaction loan fields and person create payloads', () => {
    expect(checkPersonCreate({ name: '   ' }).ok).toBe(false)
    expect(checkPersonCreate({ name: 'Ana', note: 'Friend' })).toEqual({
      ok: true,
      value: { name: 'Ana', note: 'Friend', linked_profile_id: null },
    })

    expect(
      validateTransactionLoanFields({
        type: 'expense',
        categoryHoldsLoans: false,
        personId: 1,
        loanRole: 'lent',
      })
    ).toHaveProperty('person_id')
    expect(
      validateTransactionLoanFields({
        type: 'income',
        categoryHoldsLoans: true,
        personId: 1,
        loanRole: 'lent',
      })
    ).toHaveProperty('loan_role')
    expect(
      validateTransactionLoanFields({
        type: 'expense',
        categoryHoldsLoans: true,
        personId: 1,
        loanRole: 'borrowed',
      })
    ).toHaveProperty('loan_role')
    expect(
      validateTransactionLoanFields({
        type: 'income',
        categoryHoldsLoans: true,
        personId: 1,
        loanRole: 'repaid',
      })
    ).toEqual({})
  })

  it('formats plain-language balance phrases and computes net-worth lines only when open', () => {
    expect(formatPersonBalancePhrase('Ana', 50, '€50.00')).toBe('Ana owes you €50.00')
    expect(formatPersonBalancePhrase('Ben', -20, '€20.00')).toBe('You owe Ben €20.00')
    expect(formatPersonBalancePhrase('Ivo', 0, '€0.00')).toBe('Settled with Ivo')

    const emptySummary = computePeopleSummary({
      people: [],
      loanRows: [],
      householdLegs: [],
      profileNames: new Map(),
      defaultCurrency: 'EUR',
    })
    expect(computePeopleLoansNetWorth(emptySummary)).toBeUndefined()
  })

  it('caps extracted import person names at PERSON_NAME_MAX (120 chars)', () => {
    const longName = `${'A'.repeat(115)}     ${'B'.repeat(40)}`
    const extracted = extractLoanPersonName({
      type: 'expense',
      beneficiary: longName,
    })
    expect(extracted).not.toBeNull()
    expect(extracted!.length).toBeLessThanOrEqual(120)
    expect(extracted).toBe('A'.repeat(115))
  })
})
