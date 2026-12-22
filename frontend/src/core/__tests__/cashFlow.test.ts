/**
 * shared/cashFlow.ts: the cash flow chart's two sides. Both always add up, to the cent, to the
 * larger of income and spending: spending above income takes "From savings" on the left, income
 * above spending "Kept" on the right. Small sources and categories fold into one "N more".
 */
import { describe, expect, it } from 'vitest'
import {
  cashFlowHasCents,
  cashFlowReply,
  cashFlowSides,
  FLOW_FOLD_ABOVE,
  UNCATEGORISED_NAME,
} from '../../../../shared/cashFlow'
import type { CashFlowGroup, CashFlowReply, FlowItem } from '../../../../shared/cashFlow'

const cents = (items: readonly FlowItem[]) => items.reduce((s, i) => s + i.cents, 0)

/** A reply from groups given in euros: ['income', 'Salary', 2500] and so on. */
function reply(...rows: [CashFlowGroup['type'], string | null, number][]): CashFlowReply {
  return cashFlowReply(rows.map(([type, name, euros]) => ({ type, name, cents: euros * 100 })))
}

/** Both sides hold the same total, and it is the larger of income and spending. */
function expectBalanced(r: CashFlowReply) {
  const sides = cashFlowSides(r)
  const income = Math.round(r.income * 100)
  const expense = Math.round(r.expense * 100)
  expect(sides.totalCents).toBe(Math.max(income, expense))
  expect(cents(sides.left)).toBe(sides.totalCents)
  expect(cents(sides.right)).toBe(sides.totalCents)
  return sides
}

describe('cashFlowReply', () => {
  it('sums each category to the cent, largest first, and totals what it lists', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floating point; in cents it is 30.
    const r = cashFlowReply([
      { type: 'expense', name: 'Food', cents: 10 },
      { type: 'expense', name: 'Food', cents: 20 },
      { type: 'expense', name: 'Rent', cents: 80000 },
      { type: 'income', name: 'Salary', cents: 250000 },
      { type: 'expense', name: null, cents: 2000 },
    ])
    expect(r).toEqual({
      income: 2500,
      expense: 820.3,
      incomeCategories: [{ name: 'Salary', amount: 2500 }],
      expenseCategories: [
        { name: 'Rent', amount: 800 },
        { name: UNCATEGORISED_NAME, amount: 20, uncategorised: true },
        { name: 'Food', amount: 0.3 },
      ],
    })
  })

  it('merges two profiles’ categories of one name, and keeps a category named Uncategorized apart', () => {
    const r = reply(
      ['expense', 'Groceries', 120],
      ['expense', 'Groceries', 80.5],
      ['expense', 'Uncategorized', 5],
      ['expense', null, 7]
    )
    expect(r.expenseCategories).toEqual([
      { name: 'Groceries', amount: 200.5 },
      { name: UNCATEGORISED_NAME, amount: 7, uncategorised: true },
      { name: 'Uncategorized', amount: 5 },
    ])
  })

  it('orders equal amounts by name, so both runtimes list them alike', () => {
    const r = reply(['expense', 'Zoo', 10], ['expense', 'Art', 10])
    expect(r.expenseCategories.map((c) => c.name)).toEqual(['Art', 'Zoo'])
  })

  it('leaves out a category that adds up to nothing', () => {
    const r = reply(['expense', 'Food', 0], ['income', 'Salary', 100])
    expect(r.expenseCategories).toEqual([])
    expect(r.expense).toBe(0)
  })
})

describe('cashFlowHasCents', () => {
  it('one amount with cents is enough, on either side', () => {
    expect(cashFlowHasCents(reply(['income', 'Salary', 3200], ['expense', 'Bus', 96.4]))).toBe(true)
    expect(cashFlowHasCents(reply(['income', 'Interest', 12.75], ['expense', 'Rent', 900]))).toBe(
      true
    )
  })

  it('amounts that are all whole have none, and neither has an empty period', () => {
    expect(cashFlowHasCents(reply(['income', 'Salary', 3200], ['expense', 'Rent', 900]))).toBe(
      false
    )
    expect(cashFlowHasCents(reply())).toBe(false)
  })

  it('counts cents that cancel out in the totals, as two halves of a euro do', () => {
    const r = reply(['expense', 'Coffee', 2.5], ['expense', 'Bread', 1.5])
    expect(r.expense).toBe(4)
    expect(cashFlowHasCents(r)).toBe(true)
  })
})

describe('cashFlowSides', () => {
  it('income above spending: the right side gets Kept, the left side only income', () => {
    const sides = expectBalanced(reply(['income', 'Salary', 4000], ['expense', 'Rent', 3100]))
    expect(sides.left.map((i) => [i.kind, i.name, i.cents])).toEqual([
      ['category', 'Salary', 400000],
    ])
    expect(sides.right.map((i) => [i.kind, i.name, i.cents])).toEqual([
      ['category', 'Rent', 310000],
      ['kept', 'Kept', 90000],
    ])
    expect(sides.noIncome).toBe(false)
  })

  it('spending above income: the left side gets From savings, and nothing is kept', () => {
    const sides = expectBalanced(reply(['income', 'Salary', 1000], ['expense', 'Rent', 3000]))
    expect(sides.left.map((i) => [i.kind, i.name, i.cents])).toEqual([
      ['category', 'Salary', 100000],
      ['savings', 'From savings', 200000],
    ])
    expect(sides.right.some((i) => i.kind === 'kept')).toBe(false)
  })

  it('no income: From savings feeds all the spending', () => {
    const sides = expectBalanced(reply(['expense', 'Rent', 900], ['expense', 'Food', 100.25]))
    expect(sides.noIncome).toBe(true)
    expect(sides.left.map((i) => [i.kind, i.cents])).toEqual([['savings', 100025]])
  })

  it('income and spending equal: neither From savings nor Kept', () => {
    const sides = expectBalanced(reply(['income', 'Salary', 500], ['expense', 'Rent', 500]))
    expect(sides.left.map((i) => i.kind)).toEqual(['category'])
    expect(sides.right.map((i) => i.kind)).toEqual(['category'])
  })

  it('nothing at all: two empty sides', () => {
    const sides = cashFlowSides(reply())
    expect(sides).toMatchObject({ totalCents: 0, left: [], right: [], noIncome: true })
  })

  it('shares are of the larger total, on both sides', () => {
    const sides = cashFlowSides(reply(['income', 'Salary', 1000], ['expense', 'Rent', 4000]))
    expect(sides.left.map((i) => i.share)).toEqual([0.25, 0.75])
    expect(sides.right.map((i) => i.share)).toEqual([1])
  })

  it('one, three and twenty sources all add up', () => {
    const one = reply(['income', 'Salary', 2000], ['expense', 'Rent', 1234.56])
    expectBalanced(one)
    const three = reply(
      ['income', 'Salary', 2000],
      ['income', 'Side job', 300.33],
      ['income', 'Interest', 0.67],
      ['expense', 'Rent', 1234.56]
    )
    expect(expectBalanced(three).left.map((i) => i.name)).toEqual([
      'Salary',
      'Side job',
      'Interest',
    ])
    const twenty = cashFlowReply([
      ...Array.from({ length: 20 }, (_, i) => ({
        type: 'income' as const,
        name: `Source ${i + 1}`,
        cents: 10000 + i * 713,
      })),
      { type: 'expense' as const, name: 'Rent', cents: 150000 },
    ])
    const sides = expectBalanced(twenty)
    // Folded: the first few, then "N more" holding the rest.
    expect(sides.left.length).toBeLessThanOrEqual(FLOW_FOLD_ABOVE)
    const more = sides.left.find((i) => i.kind === 'more')!
    expect(more.name).toBe(`${more.folded!.length} more`)
    expect(more.cents).toBe(cents(more.folded!))
    expect(sides.left.filter((i) => i.kind === 'category').length + more.folded!.length).toBe(20)
  })

  it('one source dominating: the small ones fold, the big one stays', () => {
    const sides = expectBalanced(
      reply(
        ['income', 'Salary', 9700],
        ['income', 'Cashback', 12],
        ['income', 'Interest', 3.5],
        ['income', 'Refund', 40],
        ['expense', 'Rent', 1000]
      )
    )
    expect(sides.left.map((i) => i.name)).toEqual(['Salary', '3 more'])
  })

  it('never folds a single small item on its own', () => {
    const sides = expectBalanced(
      reply(['income', 'Salary', 9900], ['income', 'Interest', 1], ['expense', 'Rent', 100])
    )
    expect(sides.left.map((i) => i.name)).toEqual(['Salary', 'Interest'])
  })

  it('open lists every item, and still adds up', () => {
    const twenty = cashFlowReply(
      Array.from({ length: 20 }, (_, i) => ({
        type: 'expense' as const,
        name: `Category ${i + 1}`,
        cents: 1000 + i,
      }))
    )
    const sides = cashFlowSides(twenty, { openRight: true })
    expect(sides.right.filter((i) => i.kind === 'category')).toHaveLength(20)
    expect(sides.right.some((i) => i.kind === 'more')).toBe(false)
    expect(cents(sides.right)).toBe(sides.totalCents)
    expect(cents(sides.left)).toBe(sides.totalCents)
  })

  it('keeps From savings and Kept out of the fold, last on their side', () => {
    const many = cashFlowReply([
      ...Array.from({ length: 12 }, (_, i) => ({
        type: 'expense' as const,
        name: `Category ${i + 1}`,
        cents: 5000 + i * 100,
      })),
      { type: 'income' as const, name: 'Salary', cents: 10000 },
    ])
    const sides = expectBalanced(many)
    expect(sides.left[sides.left.length - 1]!.kind).toBe('savings')
    expect(sides.right[sides.right.length - 1]!.kind).toBe('more')
  })

  it('marks the uncategorised row so a press can open entries without a category', () => {
    const sides = cashFlowSides(reply(['expense', null, 20], ['income', 'Salary', 100]))
    expect(sides.right[0]).toMatchObject({ kind: 'uncategorised', name: UNCATEGORISED_NAME })
  })
})
