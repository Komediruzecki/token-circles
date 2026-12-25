import { describe, expect, it } from 'vitest'
import {
  buildTransactionFilterHash,
  buildTransactionsApiQuery,
  hasTraceFilterCriteria,
  parseTransactionFilterHash,
} from '../../../../shared/transactionFilterUrl'
import type { TransactionFilterParams } from '../../../../shared/transactionFilterUrl'

describe('shared/transactionFilterUrl', () => {
  it('builds and round-trips standardized filter parameters', () => {
    const hash = buildTransactionFilterHash({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      categoryId: 12,
      accountId: 4,
      tag: 7,
      trace: 'Expenses: Groceries',
    })

    expect(hash).toBe(
      '#transactions?from=2026-03-01&to=2026-03-31&type=expense&categoryId=12&accountId=4&tag=7&trace=Expenses%3A+Groceries'
    )

    const parsed = parseTransactionFilterHash(hash)
    expect(parsed).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      categoryId: 12,
      accountId: 4,
      accountIds: [4],
      tag: 7,
      tagIds: [7],
      trace: 'Expenses: Groceries',
    })
  })

  it('supports legacy category name, multi-account, multi-tag, all-time, and uncategorised links', () => {
    expect(parseTransactionFilterHash('#transactions?category=Groceries&period=all')).toEqual({
      category: 'Groceries',
      period: 'all',
    })

    expect(parseTransactionFilterHash('#transactions?account=2,5&tag=3,9&uncategorised=1')).toEqual(
      {
        accountIds: [2, 5],
        tagIds: [3, 9],
        uncategorised: true,
      }
    )
  })

  it('ignores non-transaction routes and invalid values', () => {
    expect(parseTransactionFilterHash('#dashboard?from=2026-03-01&to=2026-03-31')).toBeNull()
    expect(parseTransactionFilterHash('#transactions')).toBeNull()
    expect(
      parseTransactionFilterHash('#transactions?from=bad&to=2026-03-31&type=unknown&categoryId=-2')
    ).toBeNull()

    expect(
      buildTransactionFilterHash({
        from: 'invalid',
        to: '2026-03-31',
        categoryId: -1,
      })
    ).toBe('#transactions')
  })

  it('builds server/local-first compatible /api/transactions query strings', () => {
    expect(
      buildTransactionsApiQuery(
        {
          from: '2026-03-01',
          to: '2026-03-31',
          type: 'expense',
          categoryId: 5,
          accountId: 2,
        },
        50
      )
    ).toBe(
      '/api/transactions?startDate=2026-03-01&endDate=2026-03-31&type=expense&category_ids=5&account_id=2&limit=50'
    )

    // Every category of a name: the API takes their ids, and the address keeps the name.
    const named: TransactionFilterParams = {
      period: 'all',
      category: 'Groceries',
      categoryIds: [5, 9],
    }
    expect(buildTransactionsApiQuery(named, 50)).toBe(
      '/api/transactions?category_ids=5%2C9&limit=50'
    )
    expect(buildTransactionFilterHash(named)).toBe('#transactions?period=all&category=Groceries')

    expect(buildTransactionsApiQuery({ period: 'all', type: 'income' }, 200)).toBe(
      '/api/transactions?type=income&limit=200'
    )

    expect(
      buildTransactionsApiQuery(
        {
          from: '2026-03-01',
          to: '2026-03-31',
          type: 'expense',
          tag: 7,
          excludeExcluded: true,
          netTransfers: true,
        },
        200,
        { sortByAmountAbs: true, withTotal: true }
      )
    ).toBe(
      '/api/transactions?startDate=2026-03-01&endDate=2026-03-31&type=expense&tagId=7&exclude_excluded=1&net_transfers=1&sort=amount_abs&order=desc&with_total=1&limit=200'
    )
  })

  it('round-trips excludeExcluded and netTransfers flags in hash URLs', () => {
    const hash = buildTransactionFilterHash({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      excludeExcluded: true,
      netTransfers: true,
      trace: 'Expenses',
    })
    expect(hash).toContain('excludeExcluded=1')
    expect(hash).toContain('netTransfers=1')
    expect(parseTransactionFilterHash(hash)).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      excludeExcluded: true,
      netTransfers: true,
      trace: 'Expenses',
    })
  })

  it('reports whether filter criteria are present', () => {
    expect(hasTraceFilterCriteria(undefined)).toBe(false)
    expect(hasTraceFilterCriteria({})).toBe(false)
    expect(hasTraceFilterCriteria({ trace: 'Only title' })).toBe(false)
    expect(hasTraceFilterCriteria({ period: 'all' })).toBe(true)
    expect(hasTraceFilterCriteria({ from: '2026-03-01', to: '2026-03-31' })).toBe(true)
    expect(hasTraceFilterCriteria({ category: 'Groceries' })).toBe(true)
  })
})
