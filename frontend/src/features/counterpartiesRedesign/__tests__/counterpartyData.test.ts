import { describe, expect, it } from 'vitest'
import {
  aggregateCounterparties,
  classifyCounterpartyAuto,
  counterpartyOverridesKey,
  isSmallOneOffShop,
  parseCounterpartyOverrides,
  periodDateRange,
  sortCounterparties,
} from '../counterpartyData'
import type { Category, Transaction } from '../../../types/models'

function makeCategory(overrides: Partial<Category> & Pick<Category, 'id' | 'name'>): Category {
  return {
    color: '#6e9bff',
    icon: 'tag',
    type: 'expense',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    kind: null,
    essential: null,
    created_at: '2026-01-01T00:00:00.000Z',
    profile_id: 1,
    ...overrides,
  }
}

function makeTx(overrides: Partial<Transaction> & Pick<Transaction, 'id' | 'date'>): Transaction {
  return {
    description: 'Generic memo',
    amount: 50,
    beneficiary: '',
    payor: '',
    category_id: null,
    currency: 'EUR',
    amount_local: null,
    exchange_rate: 1,
    type: 'expense',
    notes: '',
    created_at: `${overrides.date}T00:00:00.000Z`,
    updated_at: `${overrides.date}T00:00:00.000Z`,
    profile_id: 1,
    ...overrides,
  }
}

describe('counterpartyData', () => {
  const categories: Category[] = [
    makeCategory({ id: 1, name: 'Salary', type: 'income' }),
    makeCategory({ id: 2, name: 'Housing', type: 'expense', kind: 'housing' }),
    makeCategory({ id: 3, name: 'Utilities', type: 'expense', kind: 'utilities' }),
    makeCategory({ id: 4, name: 'Groceries', type: 'expense', kind: 'groceries' }),
    makeCategory({ id: 5, name: 'Eating out', type: 'expense', kind: 'eating_out' }),
    makeCategory({ id: 6, name: 'Gifts', type: 'expense', kind: 'gifts' }),
    makeCategory({ id: 7, name: 'Healthcare', type: 'expense', kind: 'health' }),
    makeCategory({
      id: 8,
      name: 'Pass-through',
      type: 'expense',
      kind: 'other',
      exclude_from_totals: true,
    }),
  ]

  it('ignores blank beneficiary/payor instead of falling back to description', () => {
    const txs: Transaction[] = [
      makeTx({
        id: 1,
        date: '2026-12-10',
        type: 'expense',
        amount: 4.5,
        description: 'Coffee shop card swipe #8812',
        beneficiary: '',
        category_id: 5,
      }),
      makeTx({
        id: 2,
        date: '2026-12-11',
        type: 'income',
        amount: 3200,
        description: 'Wire transfer',
        payor: '   ',
        category_id: 1,
      }),
      makeTx({
        id: 3,
        date: '2026-12-12',
        type: 'expense',
        amount: 1200,
        description: 'Monthly rent',
        beneficiary: '  Alpen   Apartments ',
        category_id: 2,
      }),
    ]

    const result = aggregateCounterparties(txs, categories)
    expect(result).toHaveLength(1)
    expect(result[0]!.name).toBe('Alpen Apartments')
    expect(result[0]!.outgoing).toBe(1200)
    expect(result[0]!.group).toBe('orgs')
  })

  it('respects exclude_from_totals categories and transfer rows', () => {
    const txs: Transaction[] = [
      makeTx({
        id: 1,
        date: '2026-12-10',
        type: 'expense',
        amount: 500,
        beneficiary: 'Work Travel Advance',
        category_id: 8,
      }),
      makeTx({
        id: 2,
        date: '2026-12-11',
        type: 'transfer',
        amount: 400,
        beneficiary: 'Savings Move',
      }),
      makeTx({
        id: 3,
        date: '2026-12-12',
        type: 'income',
        amount: 3800,
        payor: 'Nordic Cloud GmbH',
        category_id: 1,
      }),
    ]

    const result = aggregateCounterparties(txs, categories)
    expect(result.map((e) => e.name)).toEqual(['Nordic Cloud GmbH'])
  })

  it('classifies People & two-way, Income & organizations, and Shops & merchants', () => {
    const txs: Transaction[] = [
      // Two-way flow -> people
      makeTx({
        id: 1,
        date: '2026-12-09',
        type: 'income',
        amount: 140,
        payor: 'Helena Kovac',
        category_id: 1,
      }),
      makeTx({
        id: 2,
        date: '2026-12-01',
        type: 'expense',
        amount: 85,
        beneficiary: 'Helena Kovac',
        category_id: 5,
      }),
      // Borrowed transfer_role -> people
      makeTx({
        id: 3,
        date: '2026-12-05',
        type: 'expense',
        amount: 200,
        beneficiary: 'Tomas Novak',
        category_id: 5,
        transfer_role: 'borrowed',
      }),
      // Gifts kind -> people
      makeTx({
        id: 4,
        date: '2026-12-06',
        type: 'expense',
        amount: 60,
        beneficiary: 'Clara Meyer',
        category_id: 6,
      }),
      // Income-only -> orgs
      makeTx({
        id: 5,
        date: '2026-12-01',
        type: 'income',
        amount: 3800,
        payor: 'Nordic Cloud GmbH',
        category_id: 1,
      }),
      // Structural outgoing (housing, health) -> orgs
      makeTx({
        id: 6,
        date: '2026-12-02',
        type: 'expense',
        amount: 1200,
        beneficiary: 'Alpen Apartments',
        category_id: 2,
      }),
      makeTx({
        id: 7,
        date: '2026-12-04',
        type: 'expense',
        amount: 95,
        beneficiary: 'City Dental Clinic',
        category_id: 7,
      }),
      // Everyday retail -> shops
      makeTx({
        id: 8,
        date: '2026-12-08',
        type: 'expense',
        amount: 86.4,
        beneficiary: 'FreshMart Market',
        category_id: 4,
      }),
      makeTx({
        id: 9,
        date: '2026-12-10',
        type: 'expense',
        amount: 6.4,
        beneficiary: 'Corner Bakery 04',
        category_id: 5,
      }),
    ]

    const byName = new Map(aggregateCounterparties(txs, categories).map((e) => [e.name, e]))

    expect(byName.get('Helena Kovac')?.group).toBe('people')
    expect(byName.get('Helena Kovac')?.net).toBe(55)
    expect(byName.get('Tomas Novak')?.group).toBe('people')
    expect(byName.get('Clara Meyer')?.group).toBe('people')
    expect(byName.get('Nordic Cloud GmbH')?.group).toBe('orgs')
    expect(byName.get('Alpen Apartments')?.group).toBe('orgs')
    expect(byName.get('City Dental Clinic')?.group).toBe('orgs')
    expect(byName.get('FreshMart Market')?.group).toBe('shops')
    expect(byName.get('Corner Bakery 04')?.group).toBe('shops')
  })

  it('applies manual overrides case-insensitively and validates stored override JSON', () => {
    const parsed = parseCounterpartyOverrides(
      JSON.stringify({
        'freshmart market': 'orgs',
        'Corner Bakery 04': 'hidden',
        BadValue: 'unknown-group',
      })
    )
    expect(parsed).toEqual({
      'freshmart market': 'orgs',
      'Corner Bakery 04': 'hidden',
    })
    expect(parseCounterpartyOverrides('{not-json')).toEqual({})
    expect(counterpartyOverridesKey(7)).toBe('counterparty_overrides_7')

    const txs = [
      makeTx({
        id: 1,
        date: '2026-12-08',
        type: 'expense',
        amount: 80,
        beneficiary: 'FreshMart Market',
        category_id: 4,
      }),
      makeTx({
        id: 2,
        date: '2026-12-09',
        type: 'expense',
        amount: 6.4,
        beneficiary: 'Corner Bakery 04',
        category_id: 5,
      }),
    ]

    const byName = new Map(aggregateCounterparties(txs, categories, parsed).map((e) => [e.name, e]))
    expect(byName.get('FreshMart Market')?.group).toBe('orgs')
    expect(byName.get('FreshMart Market')?.overridden).toBe(true)
    expect(byName.get('FreshMart Market')?.autoGroup).toBe('shops')
    expect(byName.get('Corner Bakery 04')?.group).toBe('hidden')
  })

  it('evaluates small one-off shop threshold, period date ranges, and sort modes', () => {
    expect(isSmallOneOffShop({ net: -6.4, count: 1 })).toBe(true)
    expect(isSmallOneOffShop({ net: -24.99, count: 1 })).toBe(true)
    expect(isSmallOneOffShop({ net: -25, count: 1 })).toBe(false)
    expect(isSmallOneOffShop({ net: -12, count: 2 })).toBe(false)

    const refDate = new Date(2026, 11, 14) // 2026-12-14 local
    expect(periodDateRange('30d', refDate)).toEqual({
      startDate: '2026-11-14',
      endDate: '2026-12-14',
    })
    expect(periodDateRange('90d', refDate)).toEqual({
      startDate: '2026-09-15',
      endDate: '2026-12-14',
    })
    expect(periodDateRange('ytd', refDate)).toEqual({
      startDate: '2026-01-01',
      endDate: '2026-12-14',
    })
    expect(periodDateRange('all', refDate)).toBeNull()

    const autoDebt = classifyCounterpartyAuto({
      incoming: 0,
      outgoing: 120,
      hasDebtTransfer: false,
      primaryKind: 'debt',
    })
    expect(autoDebt.group).toBe('people')

    const entities = aggregateCounterparties(
      [
        makeTx({
          id: 1,
          date: '2026-12-01',
          type: 'expense',
          amount: 500,
          beneficiary: 'Beta',
          category_id: 4,
        }),
        makeTx({
          id: 2,
          date: '2026-12-12',
          type: 'expense',
          amount: 100,
          beneficiary: 'Alpha',
          category_id: 4,
        }),
        makeTx({
          id: 3,
          date: '2026-12-10',
          type: 'expense',
          amount: 40,
          beneficiary: 'Alpha',
          category_id: 4,
        }),
      ],
      categories
    )

    expect(sortCounterparties(entities, 'net').map((e) => e.name)).toEqual(['Beta', 'Alpha'])
    expect(sortCounterparties(entities, 'recent').map((e) => e.name)).toEqual(['Alpha', 'Beta'])
    expect(sortCounterparties(entities, 'count').map((e) => e.name)).toEqual(['Alpha', 'Beta'])
    expect(sortCounterparties(entities, 'name').map((e) => e.name)).toEqual(['Alpha', 'Beta'])
  })
})
