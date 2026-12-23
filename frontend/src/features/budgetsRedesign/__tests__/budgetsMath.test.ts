/**
 * The Budgets page's figures, with expected values worked out by hand. Every category and amount
 * here is invented.
 */
import { describe, expect, it } from 'vitest'
import { formatCurrency } from '../../../core/api'
import {
  adherenceSeries,
  adherenceYMax,
  allocationList,
  budgetedRows,
  budgetTotals,
  daysLeft,
  effectiveAllocated,
  filterAllocations,
  forecastRows,
  isNearOrOver,
  isUnbudgeted,
  maxSpend,
  monthParts,
  orbitStats,
  paceBarPct,
  paceLead,
  perDay,
  rowUsage,
  toCategoryAllocation,
  todayGuidePct,
  warmCategoryId,
  wholeMoney,
} from '../budgetsMath'
import type { AllocOf, CategoryAllocation } from '../budgetsMath'

let nextId = 100

function row(name: string, allocated: number, spent: number): CategoryAllocation {
  return toCategoryAllocation({
    category_id: nextId++,
    category_name: name,
    amount: allocated,
    spent,
  })
}

const saved: AllocOf = (r) => r.allocated
const eur = (n: number) => formatCurrency(n, 'EUR')
const money = (n: number) => wholeMoney(n, eur)
const CIRC = 100

describe('toCategoryAllocation and allocationList', () => {
  it('works out what is left, the share used and the status', () => {
    const r = toCategoryAllocation({
      category_id: 1,
      category_name: 'Groceries',
      amount: 400,
      spent: 150,
    })
    expect(r).toMatchObject({
      allocated: 400,
      spent: 150,
      remaining_budget: 250,
      percent_used: 38, // 37.5 rounds up
      status: 'ok',
      is_budgeted: true,
      can_allocate: true,
      rollover_enabled: false,
      budget_id: null,
      category_icon: null,
      category_color: '',
    })
  })

  it('reads `allocated` when `amount` is 0 or missing', () => {
    const r = toCategoryAllocation({
      category_id: 1,
      category_name: 'Fuel',
      amount: 0,
      allocated: 80,
      spent: 20,
    })
    expect(r.allocated).toBe(80)
    expect(r.percent_used).toBe(25)
  })

  it('derives warning at 90% and over past 100%, unless the server sent a status', () => {
    expect(
      toCategoryAllocation({ category_id: 1, category_name: 'A', amount: 100, spent: 89 }).status
    ).toBe('ok')
    expect(
      toCategoryAllocation({ category_id: 1, category_name: 'A', amount: 100, spent: 90 }).status
    ).toBe('warning')
    expect(
      toCategoryAllocation({ category_id: 1, category_name: 'A', amount: 100, spent: 100 }).status
    ).toBe('warning')
    expect(
      toCategoryAllocation({ category_id: 1, category_name: 'A', amount: 100, spent: 101 }).status
    ).toBe('over')
    expect(
      toCategoryAllocation({
        category_id: 1,
        category_name: 'A',
        amount: 100,
        spent: 10,
        status: 'over',
        percent_used: 7,
      })
    ).toMatchObject({ status: 'over', percent_used: 7 })
  })

  it('takes the list from `allocations`, then `categories`, and an empty answer as no rows', () => {
    const one = { category_id: 1, category_name: 'A', amount: 10, spent: 0 }
    expect(allocationList({ allocations: [one] })).toHaveLength(1)
    expect(allocationList({ categories: [one] })).toHaveLength(1)
    expect(allocationList(null)).toEqual([])
    expect(allocationList({})).toEqual([])
  })
})

describe('effectiveAllocated', () => {
  const r = row('Groceries', 400, 0)
  it('is the saved limit with no draft, or one that does not read as zero or more', () => {
    expect(effectiveAllocated(r, undefined)).toBe(400)
    expect(effectiveAllocated(r, '')).toBe(400)
    expect(effectiveAllocated(r, '  ')).toBe(400)
    expect(effectiveAllocated(r, 'abc')).toBe(400)
    expect(effectiveAllocated(r, '-5')).toBe(400)
    expect(effectiveAllocated(r, '12.34.56')).toBe(400)
  })
  it('is the draft when it reads, comma or dot', () => {
    expect(effectiveAllocated(r, '250,5')).toBe(250.5)
    expect(effectiveAllocated(r, '1,234.5')).toBe(1234.5)
    expect(effectiveAllocated(r, '1.150')).toBe(1150)
    expect(effectiveAllocated(r, ' 99.99 ')).toBeCloseTo(99.99, 10)
    expect(effectiveAllocated(r, '0')).toBe(0)
  })
})

describe('an empty profile', () => {
  const rows: CategoryAllocation[] = []
  it('adds up to nothing and has no budget', () => {
    expect(budgetTotals(rows, saved, undefined)).toEqual({
      income: 0,
      allocated: 0,
      spent: 0,
      remaining: 0,
      unallocated: 0,
      hasAnyBudget: false,
    })
    expect(budgetTotals(rows, saved, 2500).unallocated).toBe(2500)
  })
  it('flags nothing and lists nothing', () => {
    expect(budgetedRows(rows, saved)).toEqual([])
    expect(warmCategoryId(rows, saved)).toBeNull()
    expect(forecastRows(rows, saved, 10, 31)).toEqual([])
    expect(filterAllocations(rows, '', 'all')).toEqual([])
    expect(maxSpend(rows)).toBe(1)
  })
  it('says no limits are set', () => {
    expect(paceLead(rows, saved, { hasAnyBudget: false, monthLabel: 'March 2026', money })).toBe(
      'No monthly limits set for March 2026 yet; showing top spending categories.'
    )
    expect(orbitStats(0, 0, CIRC, money)).toEqual({
      alloc: 0,
      spent: 0,
      rem: 0,
      hasLimits: false,
      pct: 0,
      isOver: false,
      isRefund: false,
      usedLabel: '0%',
      spentPhrase: '0% spent',
      dashLen: 0,
      topText: '€0',
      subText: 'spent · no limits set',
    })
  })
  it('charts the current month alone', () => {
    expect(adherenceSeries([], { label: 'March 2026', pct: 0 })).toEqual([
      { label: 'March 2026', fullLabel: 'March 2026', pct: 0 },
    ])
  })
})

describe('one row: Groceries, 400 limit, 150 spent, on 10 March 2026', () => {
  const g = row('Groceries', 400, 150)
  const parts = monthParts('2026-03', '2026-03-10')

  it('counts the days', () => {
    expect(parts).toMatchObject({ year: 2026, mon: 3, daysInMonth: 31, day: 10, monthShort: 'Mar' })
    expect(daysLeft(parts)).toBe(21)
  })

  it('adds up the strip', () => {
    const t = budgetTotals([g], saved, 3000)
    expect(t).toEqual({
      income: 3000,
      allocated: 400,
      spent: 150,
      remaining: 250,
      unallocated: 2600,
      hasAnyBudget: true,
    })
    // 250 left over 21 days.
    expect(perDay(t.remaining, daysLeft(parts))).toBeCloseTo(11.9048, 4)
  })

  it('fills the ring to 37.5% and shows what is left', () => {
    expect(orbitStats(400, 150, CIRC, money)).toEqual({
      alloc: 400,
      spent: 150,
      rem: 250,
      hasLimits: true,
      pct: 38,
      isOver: false,
      isRefund: false,
      usedLabel: '38%',
      spentPhrase: '38% spent',
      dashLen: 37.5,
      topText: '€250',
      subText: 'remaining of €400',
    })
  })

  it('flags nothing at 37.5%', () => {
    expect(warmCategoryId([g], saved)).toBeNull()
    expect(paceLead([g], saved, { hasAnyBudget: true, monthLabel: 'March 2026', money })).toBe(
      'Every budgeted category is comfortably within its monthly limit.'
    )
  })

  it('projects 150 over 10 days to 465 for the month, 65 over the limit', () => {
    const [f] = forecastRows([g], saved, parts.day, parts.daysInMonth)
    // 150 / 10 * 31 = 465; 465 / 400 = 116%, the bar stops at 100.
    expect(f).toMatchObject({ projected: 465, hasLimit: true, diff: -65, pct: 100, allocated: 400 })
  })

  it('gives the table row and the pace bar 38%', () => {
    expect(rowUsage(400, 150)).toEqual({ rem: 250, pct: 38, barPct: 38, isOver: false })
    expect(paceBarPct(150, 400, maxSpend([g]))).toBe(38)
  })

  it('uses the draft limit in every figure that takes one', () => {
    const draft: AllocOf = () => 300
    expect(budgetTotals([g], draft, 3000)).toMatchObject({
      allocated: 300,
      remaining: 150,
      unallocated: 2700,
    })
    expect(forecastRows([g], draft, 10, 31)[0]).toMatchObject({
      allocated: 300,
      diff: -165,
      pct: 100,
    })
  })
})

describe('refunds and over-budget', () => {
  it('a refund larger than the spending makes spent negative: more left, and no bar', () => {
    const r = row('Clothing', 200, -30)
    expect(r).toMatchObject({ remaining_budget: 230, percent_used: -15, status: 'ok' })
    expect(budgetTotals([r], saved, 1000)).toMatchObject({ spent: -30, remaining: 230 })
    expect(rowUsage(200, -30)).toEqual({ rem: 230, pct: -15, barPct: 0, isOver: false })
    expect(paceBarPct(-30, 200, 1)).toBe(0)
    expect(isNearOrOver(r)).toBe(false)
  })

  it('the forecast bar of a refunded category is empty, never negative', () => {
    const r = row('Clothing', 200, -30)
    // A refund is not carried forward at a pace: -30 projected, 230 left, -15% clamps to an
    // empty bar.
    expect(forecastRows([r], saved, 10, 30)[0]).toMatchObject({ projected: -30, diff: 230, pct: 0 })
  })

  it('a net-refund month reads as a refund on the ring, never as a negative percent', () => {
    const ring = orbitStats(200, -30, CIRC, money)
    expect(ring).toMatchObject({ pct: 0, dashLen: 0, rem: 230, isRefund: true })
    expect(ring.usedLabel).toBe('Net refund')
    expect(ring.spentPhrase).toBe('a net refund')
    expect(ring.subText).toBe('remaining of €200, after €30 refunded')
    expect(JSON.stringify(ring)).not.toContain('-15')

    // Ordinary months keep their percent.
    const spent = orbitStats(200, 50, CIRC, money)
    expect(spent).toMatchObject({ pct: 25, isRefund: false, usedLabel: '25%' })
    expect(spent.spentPhrase).toBe('25% spent')
  })

  it('a refunded category with no limit is left out of the pace and the forecast', () => {
    expect(budgetedRows([row('Gifts', 0, -20)], saved)).toEqual([])
  })

  it('over the limit: the amount over, the full bar and the flag', () => {
    const dining = row('Dining', 100, 130)
    const groceries = row('Groceries', 400, 100)
    expect(dining).toMatchObject({ remaining_budget: -30, percent_used: 130, status: 'over' })
    expect(rowUsage(100, 130)).toEqual({ rem: -30, pct: 130, barPct: 100, isOver: true })
    expect(paceBarPct(130, 100, 1)).toBe(100)
    const rows = budgetedRows([groceries, dining], saved)
    expect(warmCategoryId(rows, saved)).toBe(dining.category_id)
    expect(paceLead(rows, saved, { hasAnyBudget: true, monthLabel: 'March 2026', money })).toBe(
      'Dining is €30 over its monthly limit.'
    )
  })

  it('over in total: the strip and the ring say by how much', () => {
    const t = budgetTotals([row('Dining', 100, 130), row('Fuel', 50, 60)], saved, 120)
    expect(t).toMatchObject({ allocated: 150, spent: 190, remaining: -40, unallocated: -30 })
    expect(orbitStats(t.allocated, t.spent, CIRC, money)).toMatchObject({
      isOver: true,
      pct: 127, // 190 / 150 = 126.67%
      dashLen: 100,
      topText: '€40 over',
      subText: '€190 of €150',
    })
    expect(perDay(t.remaining, 5)).toBe(0)
  })
})

describe('large amounts', () => {
  it('adds and rounds without losing whole units', () => {
    const rows = [row('Property', 9_876_543.21, 1_234_567.89), row('Yacht', 2_000_000, 2_500_000.5)]
    const t = budgetTotals(rows, saved, 15_000_000)
    expect(t.allocated).toBeCloseTo(11_876_543.21, 2)
    expect(t.spent).toBeCloseTo(3_734_568.39, 2)
    expect(t.remaining).toBeCloseTo(8_141_974.82, 2)
    expect(money(t.remaining)).toBe('€8,141,975')
    expect(money(t.unallocated)).toBe('€3,123,457')
    expect(rowUsage(2_000_000, 2_500_000.5)).toMatchObject({ pct: 125, barPct: 100, isOver: true })
  })
})

describe('several currencies', () => {
  it('rows carry no currency, so totals add amounts as they come', () => {
    // The Worker sends every row in the profile's base currency; the page does no conversion.
    const t = budgetTotals([row('Travel', 100, 40), row('Rent', 1000, 1000)], saved, 0)
    expect(t).toMatchObject({ allocated: 1100, spent: 1040 })
  })

  it('formats in whatever currency the caller passes, whole units only', () => {
    const inCur = (c: string) => (n: number) => wholeMoney(n, (m) => formatCurrency(m, c))
    expect(inCur('EUR')(1234.4)).toBe('€1,234')
    expect(inCur('USD')(1234.5)).toBe('$1,235')
    expect(inCur('GBP')(-1234.6)).toBe('-£1,235')
    expect(inCur('JPY')(1_000_000)).toBe('¥1,000,000')
    expect(inCur('CHF')(1234)).toBe('CHF\u00a01,234')
    // Halves go up, so -2.5 is -2; what rounds to nothing has no minus sign.
    expect(inCur('EUR')(-2.5)).toBe('-€2')
    expect(inCur('EUR')(-0.4)).toBe('€0')
  })
})

describe('budgetedRows and maxSpend', () => {
  it('puts rows with a limit first, then by spending, and leaves out rows with neither', () => {
    const a = row('A', 0, 50)
    const b = row('B', 100, 10)
    const c = row('C', 200, 80)
    const d = row('D', 0, 0)
    expect(budgetedRows([a, b, c, d], saved).map((r) => r.category_name)).toEqual(['C', 'B', 'A'])
    const withDraft: AllocOf = (r) => (r === a ? 30 : r.allocated)
    expect(budgetedRows([a, b, c, d], withDraft).map((r) => r.category_name)).toEqual([
      'C',
      'A',
      'B',
    ])
    expect(maxSpend([a, b, c])).toBe(80)
    expect(paceBarPct(50, 0, 200)).toBe(25)
  })
})

describe('filterAllocations', () => {
  const rows = [row('Groceries', 400, 320), row('Dining Out', 100, 50), row('Gifts', 0, 20)]
  it('matches the name case-insensitively and trims the search', () => {
    expect(filterAllocations(rows, '  DINING ', 'all').map((r) => r.category_name)).toEqual([
      'Dining Out',
    ])
  })
  it('near means at 80% of the saved limit or more; unbudgeted means no saved limit', () => {
    expect(filterAllocations(rows, '', 'near').map((r) => r.category_name)).toEqual(['Groceries'])
    expect(filterAllocations(rows, '', 'unbudgeted').map((r) => r.category_name)).toEqual(['Gifts'])
    expect(rows.filter(isUnbudgeted)).toHaveLength(1)
  })
})

describe('warmCategoryId and paceLead', () => {
  it('flags a category its bills have settled only once it is over, whatever it is called', () => {
    // Rent paid on its bill, nothing else spent and nothing more due: done for the month.
    for (const name of ['Rent', 'Najam']) {
      const rent = row(name, 1000, 950)
      const bills = new Map([[rent.category_id, { left: 0, paid: 950 }]])
      expect(warmCategoryId([rent], saved, bills), name).toBeNull()
      const rentOver = row(name, 1000, 1050)
      const billsOver = new Map([[rentOver.category_id, { left: 0, paid: 1050 }]])
      expect(warmCategoryId([rentOver], saved, billsOver), name).toBe(rentOver.category_id)
    }
  })

  it('flags a category near its limit that no bill explains, whatever it is called', () => {
    // Its name was enough to leave Housing out, and to keep Parents in.
    for (const name of ['Housing', 'Parents']) {
      const near = row(name, 1000, 950)
      expect(warmCategoryId([near], saved, new Map()), name).toBe(near.category_id)
    }
  })

  it('flags only a category over its limit when there is no pace to judge by', () => {
    // A month that is over, or one whose bills could not be read (bills: null).
    const rent = row('Housing', 1650, 1650)
    const near = row('Groceries', 400, 380)
    const over = row('Eating out', 200, 220)
    expect(warmCategoryId([rent, near], saved, null)).toBeNull()
    expect(warmCategoryId([rent, near, over], saved, null)).toBe(over.category_id)
    const opts = { hasAnyBudget: true, monthLabel: 'November 2026', money, bills: null }
    expect(paceLead([rent, near], saved, opts)).toBe(
      'No budgeted category is over its monthly limit.'
    )
    expect(paceLead([rent, near, over], saved, opts)).toBe(
      'Eating out is €20 over its monthly limit.'
    )
  })

  it('flags the most used category, the first one on a tie', () => {
    const a = row('A', 100, 85)
    const b = row('B', 100, 95)
    const c = row('C', 100, 95)
    expect(warmCategoryId([a, b, c], saved)).toBe(b.category_id)
  })

  it('names how many other budgeted categories are on pace', () => {
    const near = row('Groceries', 400, 360)
    const opts = { hasAnyBudget: true, monthLabel: 'March 2026', money }
    expect(paceLead([near], saved, opts)).toBe('Groceries is near its monthly limit.')
    expect(paceLead([near, row('Fuel', 100, 10)], saved, opts)).toBe(
      'Groceries is near its monthly limit; 1 other category is on pace.'
    )
    expect(paceLead([near, row('Fuel', 100, 10), row('Gifts', 0, 30)], saved, opts)).toBe(
      'Groceries is near its monthly limit; 1 other category is on pace.'
    )
    expect(paceLead([near, row('Fuel', 100, 10), row('Phone', 50, 5)], saved, opts)).toBe(
      'Groceries is near its monthly limit; 2 other categories are on pace.'
    )
  })
})

describe('monthParts', () => {
  it('measures a past month at its last day and a future one at day 1', () => {
    const past = monthParts('2026-02', '2026-03-10')
    expect(past).toMatchObject({ daysInMonth: 28, day: 28 })
    expect(daysLeft(past)).toBe(0)
    expect(perDay(500, daysLeft(past))).toBe(0)
    expect(monthParts('2026-04', '2026-03-10')).toMatchObject({ daysInMonth: 30, day: 1 })
  })

  it('knows the month before across a year and a leap February', () => {
    expect(monthParts('2026-01', '2026-01-15')).toMatchObject({
      prevShort: 'Dec',
      prevYm: '2025-12',
      prevLong: 'December 2025',
    })
    expect(monthParts('2028-02', '2028-02-29')).toMatchObject({ daysInMonth: 29, day: 29 })
  })

  it('falls back to today for an unreadable month', () => {
    expect(monthParts('', '2026-03-10')).toMatchObject({ year: 2026, mon: 3, daysInMonth: 31 })
  })
})

describe('forecastRows', () => {
  it('keeps a paid bill as spent, adds a bill still due, and caps the list at six rows with a limit', () => {
    const rent = row('Najam', 1000, 1000)
    const phone = row('Phone', 100, 10)
    const rest = Array.from({ length: 7 }, (_, i) => row(`C${i}`, 100, 10))
    const bills = new Map([
      [rent.category_id, { left: 0, paid: 1000 }],
      // 10 paid on its bill, and 40 more due by the month's end.
      [phone.category_id, { left: 40, paid: 10 }],
    ])
    const out = forecastRows([rent, phone, ...rest], saved, 10, 30, bills)
    expect(out).toHaveLength(6)
    expect(out[0]).toMatchObject({ projected: 1000, diff: 0, pct: 100 })
    expect(out[1]).toMatchObject({ projected: 50, diff: 50, pct: 50 })
    // 10 / 10 * 30 = 30 of 100.
    expect(out[2]).toMatchObject({ projected: 30, diff: 70, pct: 30 })
  })

  it('carries forward the pace of a category named like a fixed cost with no bill', () => {
    const [housing] = forecastRows([row('Housing', 1000, 500)], saved, 10, 30)
    expect(housing).toMatchObject({ projected: 1500, diff: -500 })
  })

  it('with no limit anywhere, sizes bars against the largest projection', () => {
    const out = forecastRows([row('A', 0, 100), row('B', 0, 50)], saved, 10, 30)
    expect(out.map((r) => [r.projected, r.pct, r.hasLimit, r.diff])).toEqual([
      [300, 100, false, 0],
      [150, 50, false, 0],
    ])
  })
})

describe('adherence', () => {
  it('keeps the last six months, oldest first, as whole percentages', () => {
    const months = [
      '2025-08',
      '2025-12',
      '2025-09',
      '2026-01',
      '2025-10',
      '2026-02',
      '2025-11',
      '2026-03',
    ]
    const improvements = months.map((month, i) => ({
      month,
      adherence_pct: 80 + i + 0.5,
      total_budget: 0,
      total_spent: 0,
    }))
    const s = adherenceSeries(improvements, { label: 'x', pct: 0 })
    expect(s.map((p) => p.label)).toEqual(['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'])
    // Oct is index 4: 84.5 rounds to 85.
    expect(s[0]).toEqual({ label: 'Oct', fullLabel: 'October 2025', pct: 85 })
  })

  it('writes a single month with its year, and a missing share as 0', () => {
    const s = adherenceSeries(
      [
        {
          month: '2026-03',
          adherence_pct: undefined as unknown as number,
          total_budget: 0,
          total_spent: 0,
        },
      ],
      { label: 'x', pct: 0 }
    )
    expect(s).toEqual([{ label: 'Mar 2026', fullLabel: 'March 2026', pct: 0 }])
  })

  it('tops the scale at 120% or 10 points above the highest month', () => {
    expect(adherenceYMax([{ pct: 50 }])).toBe(120)
    expect(adherenceYMax([{ pct: 130 }, { pct: 90 }])).toBe(140)
  })
})

describe('todayGuidePct', () => {
  it('is the share of the month gone, 0 to 100', () => {
    expect(todayGuidePct(10, 31)).toBeCloseTo(32.258, 3)
    expect(todayGuidePct(31, 31)).toBe(100)
    expect(todayGuidePct(0, 0)).toBe(0)
  })
})
