/**
 * The two choices behind what an import leaves to the person are in shared/filing/policy.ts and
 * nowhere else: changing either there is the whole change.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { planImport } from '../../../../shared/importPlan'
import type * as Policy from '../../../../shared/filing/policy'

const choice = vi.hoisted(() => ({
  unsure: 'open' as 'open' | 'file',
  unmatched: null as string | null,
}))

vi.mock('../../../../shared/filing/policy', async (importOriginal) => ({
  ...(await importOriginal<typeof Policy>()),
  get UNSURE_ROWS() {
    return choice.unsure
  },
  get UNMATCHED_CATEGORY() {
    return choice.unmatched
  },
}))

/** A statement of two rows: one a built-in keyword knows, one nothing knows. */
function importOf() {
  const statementRow = (description: string, category: string) => ({
    date: '2026-11-05',
    description,
    amount: '-10',
    category,
    type: 'Expense',
  })
  const plan = planImport(
    [statementRow('KONZUM PLUMBUS', 'Groceries'), statementRow('QUIMBY', 'Other')],
    { accounts: [], categories: [{ id: 4, name: 'Groceries', type: 'expense' }], transactions: [] },
    {
      accountTypes: {},
      today: '2026-12-21',
      defaultCurrency: 'EUR',
      preview: false,
      noMeansOfPayment: 'credit-destination',
      categoryGuesses: ['Groceries', ''],
      categoryRules: [{ category: 'Groceries', keywords: ['konzum'] }],
    }
  )
  return {
    rows: plan.rows.map((row) => [row.category, row.filedBy]),
    made: plan.categories.map((category) => category.name),
    withoutCategory: plan.withoutCategory,
  }
}

describe('what an import leaves to the person', () => {
  beforeEach(() => {
    choice.unsure = 'open'
    choice.unmatched = null
  })

  it('unsure rows stay open, and rows nothing matches get no category', () => {
    expect(importOf()).toEqual({
      rows: [
        [null, null],
        [null, null],
      ],
      made: [],
      withoutCategory: 2,
    })
  })

  it('unsure rows can be filed under their first offer instead', () => {
    choice.unsure = 'file'
    expect(importOf().rows).toEqual([
      [{ id: 4 }, 'keyword'],
      [null, null],
    ])
  })

  it('rows nothing matches can go to Other instead', () => {
    choice.unmatched = 'Other'
    expect(importOf()).toEqual({
      rows: [
        [{ make: 'other' }, null],
        [{ make: 'other' }, null],
      ],
      made: ['Other'],
      withoutCategory: 0,
    })
  })
})
