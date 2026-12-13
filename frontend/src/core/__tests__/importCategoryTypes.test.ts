/**
 * The types an import gives a sheet's values before anyone looks (shared/importCategoryTypes.ts):
 * Map columns, a saved sheet's Sync, and the daily cron all start from them.
 *
 * Every Means of Payment value used to be typed Account, last so it won over the keyword guess. A
 * refund row often carries the category it refunds in Means of Payment and the account in
 * Category, so each category that had a refund became an account, and the import created it.
 * The rows now decide: a value they use more often as an account than as a category is one.
 */
import { describe, expect, it } from 'vitest'
import { freshImportTypes, syncTypes } from '../../../../shared/importCategoryTypes'

const MAPPING = { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 }

const sheet: string[][] = [
  ['2026-03-01', 'Shoes', '40.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-02', 'Shirt', '25.00', 'Clothes', 'Main Card', 'Expense'],
  ['2026-03-03', 'Pizza', '18.00', 'Eating out', 'Main Card', 'Expense'],
  // A refund, written with the columns the other way round.
  ['2026-03-05', 'Shoes returned', '40.00', 'Main Card', 'Clothes', 'Income'],
  ['2026-03-06', 'To the jar', '100.00', 'Coin Jar', 'Main Card', 'Transfer'],
]

describe("the types a fresh import gives a sheet's values", () => {
  it('keeps a category that a refund row carries in Means of Payment a category', () => {
    const types = freshImportTypes(sheet, MAPPING)
    expect(types.Clothes).toBe('expense')
    expect(types['Eating out']).toBe('expense')
  })

  it('types a value the rows use more often as an account than as a category as an account', () => {
    // "Main Card" pays four rows and is the Category of one, and no keyword marks it.
    expect(freshImportTypes(sheet, MAPPING)['Main Card']).toBe('account')
  })

  it("types a value only a Means of Payment or a transfer's destination uses as an account", () => {
    expect(freshImportTypes(sheet, MAPPING)['Coin Jar']).toBe('account')
    const paidOnly = freshImportTypes(
      [['2026-03-01', 'Bus', '2.00', 'Travel', 'Pocket Money', 'Expense']],
      MAPPING
    )
    expect(paidOnly['Pocket Money']).toBe('account')
  })

  it('keeps the keyword guess for a value used as often as a category as an account', () => {
    const types = freshImportTypes(
      [
        ['2026-03-01', 'Gift for a friend', '30.00', 'Presents', 'Main Card', 'Expense'],
        ['2026-03-02', 'Cash for presents', '30.00', 'Presents', 'Main Card', 'Transfer'],
      ],
      MAPPING
    )
    expect(types.Presents).toBe('expense')
  })

  it('still lets the keyword guess name an account the rows use as a category', () => {
    const types = freshImportTypes(
      [['2026-03-01', 'Monthly saving', '50.00', 'Savings', 'Main Card', 'Expense']],
      MAPPING
    )
    expect(types.Savings).toBe('account')
  })

  it("lets a saved sheet's own types win over the rows", () => {
    const types = syncTypes(sheet, MAPPING, { Clothes: 'account', 'Coin Jar': 'expense' })
    expect(types?.Clothes).toBe('account')
    expect(types?.['Coin Jar']).toBe('expense')
    expect(types?.['Main Card']).toBe('account')
  })
})
