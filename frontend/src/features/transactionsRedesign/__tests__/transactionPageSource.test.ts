/**
 * Where the list's pages come from on a server that predates keyset paging
 * (transactionPageSource.ts): every row read once and cut into the same pages in the browser.
 */
import { describe, expect, it } from 'vitest'
import { TransactionPager } from '../transactionPager'
import { createPageSource } from '../transactionPageSource'
import type { Transaction } from '../../../types/models'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function entry(id: number, fields: Partial<Transaction>): Transaction {
  return {
    id,
    date: '2026-03-01',
    amount: 1,
    type: 'expense',
    profile_id: 1,
    ...fields,
  } as Transaction
}

describe('a page source on an old server', () => {
  it('walks the category order once each when the categories here disagree with the rows', async () => {
    // Profile 1's rows in Alpha and Bravo; 60 rows of the household's other profile, whose
    // category is not among the categories here; and rows in a category renamed since the read.
    const rows: Transaction[] = [
      ...Array.from({ length: 30 }, (_, i) =>
        entry(i + 1, { category_id: 1, category_name: 'Alpha' })
      ),
      ...Array.from({ length: 30 }, (_, i) =>
        entry(i + 31, { category_id: 2, category_name: 'Bravo' })
      ),
      ...Array.from({ length: 60 }, (_, i) =>
        entry(i + 61, { profile_id: 2, category_id: 9, category_name: 'Zulu' })
      ),
      ...Array.from({ length: 20 }, (_, i) =>
        entry(i + 121, { category_id: 3, category_name: 'Old name' })
      ),
    ]
    const categories = new Map([
      [1, { id: 1, name: 'Alpha', profile_id: 1 }],
      [2, { id: 2, name: 'Bravo', profile_id: 1 }],
      [3, { id: 3, name: 'New name', profile_id: 1 }],
    ])
    const source = createPageSource({
      // The old server answers its whole list, not a keyset page.
      request: () => Promise.resolve(rows),
      everyRow: () => Promise.resolve(rows),
      lookups: () => ({
        activeProfileId: 1,
        categoryOf: (row) => {
          const cat = typeof row.category_id === 'number' ? categories.get(row.category_id) : null
          return cat && cat.profile_id === row.profile_id ? cat : undefined
        },
        accountName: () => undefined,
        tagsOf: () => [],
      }),
      profileIds: () => [1, 2],
    })
    const pager = new TransactionPager<Transaction>({
      fetchPage: source.fetchPage,
      onChange: () => {},
    })
    pager.reset({ sort: 'category_name', order: 'asc' })
    await settle()
    for (let i = 0; i < 6 && pager.tail === 'more'; i++) {
      pager.want(true)
      await settle()
    }
    expect(source.legacy).toBe(true)
    expect(pager.tail).toBe('done')
    const ids = pager.loadedRows().map((row) => row.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...ids].sort((a, b) => a - b)).toEqual(rows.map((row) => row.id))
  })
})
