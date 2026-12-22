/**
 * The Analytics redesign page's figures, pinned with hand-computed values. Every amount below is
 * invented. The expected values are worked out in the comments beside them, not by calling the
 * function under test a second time.
 */
import { describe, expect, it } from 'vitest'
import {
  analyticsQuerySuffix,
  availableYearList,
  buildFlowLayout,
  buildFlowSinks,
  buildQuarters,
  buildYearMonths,
  categoryShareOfExpensesPct,
  countedWindow,
  hasAnyYearData,
  heatDaysFromDates,
  incomeSourceList,
  keptVsPreviousYear,
  meetsSavingsTarget,
  monthlyAverage,
  monthlyFetchWindow,
  monthsToRequest,
  planDayDrillDown,
  previousYearKept,
  quarterBarWidthPct,
  rankCategoryTotals,
  savingsRatePct,
  stripZeroCents,
  topExpenseCategories,
  yearTotals,
} from '../analyticsMath'
import type { CategoryTrendsRow, MonthlyStatsRow } from '../analyticsMath'

const usd = (n: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n)

// A year with a deficit month (Feb), a refund-heavy month whose expense is negative (Apr), empty
// months, and two rows from the year before.
const ROWS: MonthlyStatsRow[] = [
  { month: '2024-11', income: 1000, expense: 400 },
  { month: '2024-12', income: 500, expense: 700 },
  { month: '2025-01', income: 3000, expense: 1200 },
  { month: '2025-02', income: 3000, expense: 3500 },
  { month: '2025-04', income: 2500, expense: -150 },
  { month: '2025-12-01', income: 4000, expense: 1000 },
]

const EXPENSE_CATS: CategoryTrendsRow[] = [
  { category: 'groceries', category_name: 'Groceries', data: [100, 250.5, 0] }, // 350.5
  { category: 'rent', category_name: 'Rent', data: [1200, 1200] }, // 2400
  { category: 'electronics', category_name: 'Electronics', data: [300, -500] }, // -200: dropped
  { category: '', data: [50] }, // 50, named Uncategorized
  { category: 'zero', category_name: 'Zero', data: [0, 0] }, // 0: dropped
  { category: 'travel', category_name: 'Travel', data: [800] },
  { category: 'dining', category_name: 'Dining', data: [70, 50] }, // 120
  { category: 'health', category_name: 'Health', data: [60] },
]

describe('buildYearMonths and yearTotals', () => {
  it('gives twelve zero months and a 0% rate (not NaN) for an empty profile', () => {
    const months = buildYearMonths([], 2025)
    expect(months).toHaveLength(12)
    expect(months[0]).toEqual({
      index: 0,
      label: 'Jan',
      ym: '2025-01',
      income: 0,
      expense: 0,
      kept: 0,
    })
    expect(months[11]!.ym).toBe('2025-12')
    expect(yearTotals(months)).toEqual({ income: 0, expenses: 0, kept: 0, savingsRate: 0 })
  })

  it('places one row in its month and totals it', () => {
    const months = buildYearMonths([{ month: '2025-06', income: 2000, expense: 500 }], 2025)
    expect(months[5]).toMatchObject({ ym: '2025-06', income: 2000, expense: 500, kept: 1500 })
    expect(months.filter((m) => m.income !== 0 || m.expense !== 0)).toHaveLength(1)
    // 1500 / 2000 = 75%
    expect(yearTotals(months)).toEqual({ income: 2000, expenses: 500, kept: 1500, savingsRate: 75 })
  })

  it('sums deficit and negative-expense (refund) months as signed numbers', () => {
    const months = buildYearMonths(ROWS, 2025)
    expect(months[1]!.kept).toBe(-500) // 3000 - 3500
    expect(months[3]!.kept).toBe(2650) // 2500 - (-150)
    expect(months[11]!.income).toBe(4000) // '2025-12-01' is read as 2025-12
    const t = yearTotals(months)
    expect(t.income).toBe(12500) // 3000 + 3000 + 2500 + 4000
    expect(t.expenses).toBe(5550) // 1200 + 3500 - 150 + 1000
    expect(t.kept).toBe(6950)
    expect(t.savingsRate).toBeCloseTo(55.6, 10) // 6950 / 12500
  })

  it('ignores rows of other years', () => {
    const t = yearTotals(buildYearMonths(ROWS, 2024))
    expect(t).toEqual({ income: 1500, expenses: 1100, kept: 400, savingsRate: (400 / 1500) * 100 })
  })

  it('lets the later row win when the API sends one month twice', () => {
    const months = buildYearMonths(
      [
        { month: '2025-03', income: 100, expense: 10 },
        { month: '2025-03', income: 900, expense: 90 },
      ],
      2025
    )
    expect(months[2]).toMatchObject({ income: 900, expense: 90, kept: 810 })
  })

  it('treats a null income or expense in a row as zero', () => {
    const rows = [{ month: '2025-05', income: null, expense: 40 }] as unknown as MonthlyStatsRow[]
    expect(buildYearMonths(rows, 2025)[4]).toMatchObject({ income: 0, expense: 40, kept: -40 })
  })

  it('keeps cent precision at 9,999,999,999.99 a month', () => {
    const one = yearTotals(
      buildYearMonths([{ month: '2025-01', income: 9999999999.99, expense: 0 }], 2025)
    )
    // Doubles near 1e10 are about 2e-6 apart, so a 5e-7 tolerance only passes the exact value.
    expect(one.income).toBeCloseTo(9999999999.99, 6)
    expect(one.kept).toBeCloseTo(9999999999.99, 6)
    expect(one.savingsRate).toBe(100)

    const rows = Array.from({ length: 12 }, (_, i) => ({
      month: `2025-${String(i + 1).padStart(2, '0')}`,
      income: 9999999999.99,
      expense: 0.01,
    }))
    const t = yearTotals(buildYearMonths(rows, 2025))
    expect(t.income).toBeCloseTo(119999999999.88, 2)
    expect(t.expenses).toBeCloseTo(0.12, 10)
    expect(t.kept).toBeCloseTo(119999999999.76, 2)
    expect(t.savingsRate.toFixed(1)).toBe('100.0')
    // What the KPI strip prints: whole units, cents stripped.
    expect(stripZeroCents(usd(Math.round(t.income), 'EUR'))).toBe('€120,000,000,000')
  })

  it('sums amounts as bare numbers and never converts currencies', () => {
    // The Worker already sums COALESCE(amount_local, amount), so rows carry no currency. Two rows
    // that came from different source currencies are added as plain numbers.
    const rows: MonthlyStatsRow[] = [
      { month: '2025-01', income: 1000, expense: 0 }, // e.g. converted from USD
      { month: '2025-02', income: 1000, expense: 0 }, // e.g. a JPY row with no conversion
    ]
    expect(yearTotals(buildYearMonths(rows, 2025)).income).toBe(2000)
  })
})

describe('savings rate and previous year', () => {
  it('returns 0, never NaN or Infinity, when income is zero or negative', () => {
    expect(savingsRatePct(0, 0)).toBe(0)
    expect(savingsRatePct(0, -500)).toBe(0)
    expect(savingsRatePct(-100, -100)).toBe(0)
  })

  it('goes negative in a deficit year', () => {
    expect(savingsRatePct(1000, -500)).toBe(-50)
  })

  it('meets the 20% target at exactly 20%', () => {
    expect(meetsSavingsTarget(20)).toBe(true)
    expect(meetsSavingsTarget(19.99)).toBe(false)
    expect(meetsSavingsTarget(-50)).toBe(false)
  })

  it('sums the previous year, and is null when it has no rows', () => {
    expect(previousYearKept(ROWS, 2025)).toBe(400) // (1000 - 400) + (500 - 700)
    expect(previousYearKept(ROWS, 2024)).toBeNull()
    expect(previousYearKept([], 2025)).toBeNull()
  })

  it('compares this year with the previous one', () => {
    expect(keptVsPreviousYear(6950, 400)).toBe(6550)
    expect(keptVsPreviousYear(-300, 200)).toBe(-500)
    expect(keptVsPreviousYear(0, 0)).toBe(0)
    expect(keptVsPreviousYear(100, null)).toBeNull()
  })

  it('averages over twelve months', () => {
    expect(monthlyAverage(5550)).toBe(462.5)
    expect(monthlyAverage(-1200)).toBe(-100)
    expect(monthlyAverage(0)).toBe(0)
  })
})

describe('categories', () => {
  it('ranks positive category totals and drops refund-dominated ones', () => {
    expect(topExpenseCategories(EXPENSE_CATS)).toEqual([
      { name: 'Rent', amount: 2400 },
      { name: 'Travel', amount: 800 },
      { name: 'Groceries', amount: 350.5 },
      { name: 'Dining', amount: 120 },
      { name: 'Health', amount: 60 },
      { name: 'Uncategorized', amount: 50 },
    ])
  })

  it('names a dataset by category_name, then category, then the fallback', () => {
    expect(
      rankCategoryTotals(
        [
          { category: 'slug', category_name: '', data: [3] },
          { category: '', data: [2] },
        ],
        'Income'
      )
    ).toEqual([
      { name: 'slug', amount: 3 },
      { name: 'Income', amount: 2 },
    ])
  })

  it('is empty for no datasets', () => {
    expect(topExpenseCategories([])).toEqual([])
  })

  it('gives the top five share of expenses as a whole percent', () => {
    const top5 = topExpenseCategories(EXPENSE_CATS).slice(0, 5)
    // 2400 + 800 + 350.5 + 120 + 60 = 3730.5; 3730.5 / 5550 = 67.2%
    expect(categoryShareOfExpensesPct(top5, 5550)).toBe(67)
    expect(categoryShareOfExpensesPct([], 5550)).toBe(0)
  })

  it('returns 0 share when expenses are zero or negative', () => {
    expect(categoryShareOfExpensesPct([{ name: 'Rent', amount: 100 }], 0)).toBe(0)
    expect(categoryShareOfExpensesPct([{ name: 'Rent', amount: 100 }], -150)).toBe(0)
  })

  // Existing behaviour, kept on purpose (see the report): when a refund-dominated category is
  // dropped from the ranking, its negative total still lowers totalExpenses, so the top five can
  // add up to more than the year's expenses. The share is then capped at 100% rather than shown
  // as 124%.
  it('caps the share at 100% when the top categories exceed total expenses', () => {
    const top5 = topExpenseCategories(EXPENSE_CATS).slice(0, 5)
    // 3730.5 / 3000 = 124.35%
    expect(categoryShareOfExpensesPct(top5, 3000)).toBe(100)
  })
})

describe('incomeSourceList', () => {
  const INCOME: CategoryTrendsRow[] = [
    { category: 'salary', category_name: 'Salary', data: [5000, 5000] },
    { category: 'freelance', category_name: 'Freelance', data: [2500] },
    { category: 'interest', category_name: 'Interest', data: [12.5] },
    { category: 'gifts', category_name: 'Gifts', data: [300] },
    { category: 'resale', category_name: 'Resale', data: [40] },
    { category: 'chargeback', category_name: 'Chargeback', data: [-90] },
  ]

  it('keeps the four largest positive sources', () => {
    expect(incomeSourceList(INCOME, 12852.5)).toEqual([
      { name: 'Salary', amount: 10000 },
      { name: 'Freelance', amount: 2500 },
      { name: 'Gifts', amount: 300 },
      { name: 'Resale', amount: 40 },
    ])
  })

  it('falls back to one Total income source, then to none', () => {
    expect(incomeSourceList([], 12500)).toEqual([{ name: 'Total income', amount: 12500 }])
    expect(incomeSourceList([{ category: 'x', data: [-5] }], 0)).toEqual([])
    expect(incomeSourceList([], -20)).toEqual([])
  })
})

describe('quarters', () => {
  it('splits the year into four quarters with their own rates', () => {
    const q = buildQuarters(buildYearMonths(ROWS, 2025), 2025)
    expect(q.map((x) => x.label)).toEqual(['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025'])
    // Q1: income 3000 + 3000, expense 1200 + 3500
    expect(q[0]).toMatchObject({ income: 6000, expense: 4700, kept: 1300 })
    expect(q[0]!.rate).toBeCloseTo(21.6667, 4) // 1300 / 6000
    // Q2: a negative expense pushes the rate above 100%
    expect(q[1]).toEqual({ label: 'Q2 2025', income: 2500, expense: -150, kept: 2650, rate: 106 })
    expect(q[2]).toEqual({ label: 'Q3 2025', income: 0, expense: 0, kept: 0, rate: 0 })
    expect(q[3]).toEqual({ label: 'Q4 2025', income: 4000, expense: 1000, kept: 3000, rate: 75 })
  })

  it('gives zero quarters for an empty profile', () => {
    for (const q of buildQuarters(buildYearMonths([], 2025), 2025)) {
      expect(q).toMatchObject({ income: 0, expense: 0, kept: 0, rate: 0 })
    }
  })

  it('maps a rate onto the 0 to 40% bar, with a 2% stub', () => {
    expect(quarterBarWidthPct(20)).toBe(50)
    expect(quarterBarWidthPct(21.666666666666668)).toBeCloseTo(54.1667, 4)
    expect(quarterBarWidthPct(106)).toBe(100)
    expect(quarterBarWidthPct(0)).toBe(2)
    expect(quarterBarWidthPct(-50)).toBe(2)
    expect(quarterBarWidthPct(0.4)).toBe(2) // 1% is under the stub
  })
})

describe('hasAnyYearData and heatDaysFromDates', () => {
  it('is false for an empty profile and true with any one signal', () => {
    const none = { totalIncome: 0, totalExpenses: 0, categoryCount: 0, heatmapDayCount: 0 }
    expect(hasAnyYearData(none)).toBe(false)
    expect(hasAnyYearData({ ...none, totalIncome: 1 })).toBe(true)
    expect(hasAnyYearData({ ...none, totalExpenses: 0.01 })).toBe(true)
    expect(hasAnyYearData({ ...none, categoryCount: 1 })).toBe(true)
    expect(hasAnyYearData({ ...none, heatmapDayCount: 1 })).toBe(true)
  })

  it('treats a refunds-only year with no heatmap days as having no data', () => {
    expect(
      hasAnyYearData({ totalIncome: 0, totalExpenses: -150, categoryCount: 0, heatmapDayCount: 0 })
    ).toBe(false)
  })

  it('turns the day map into days, nulls into zero, negatives kept', () => {
    const dates = {
      '2025-01-02': 45.5,
      '2025-01-03': 0,
      '2025-01-04': null,
      '2025-01-05': -20,
    } as unknown as Record<string, number>
    expect(heatDaysFromDates(dates)).toEqual([
      { date: '2025-01-02', amount: 45.5 },
      { date: '2025-01-03', amount: 0 },
      { date: '2025-01-04', amount: 0 },
      { date: '2025-01-05', amount: -20 },
    ])
    expect(heatDaysFromDates(undefined)).toEqual([])
    expect(heatDaysFromDates({})).toEqual([])
  })
})

describe('cash flow', () => {
  const top5 = topExpenseCategories(EXPENSE_CATS).slice(0, 5) // sums to 3730.5

  it('adds other spending and kept after the top categories', () => {
    const sinks = buildFlowSinks(top5, 5550, 6950)
    expect(sinks.slice(5)).toEqual([
      { name: 'Other spending', amount: 1819.5, kept: false }, // 5550 - 3730.5
      { name: 'Kept (savings)', amount: 6950, kept: true },
    ])
    expect(sinks).toHaveLength(7)
  })

  it('shows no kept sink in a deficit year and no other sink when categories cover it all', () => {
    expect(buildFlowSinks(top5, 3000, -500).map((s) => s.name)).toEqual([
      'Rent',
      'Travel',
      'Groceries',
      'Dining',
      'Health',
    ])
  })

  it('has no sinks for an empty profile', () => {
    expect(buildFlowSinks([], 0, 0)).toEqual([])
  })

  it('lays out an empty profile without NaN', () => {
    const layout = buildFlowLayout({ totalIncome: 0, incomeSources: [], sinks: [] })
    expect(layout.midH).toBe(24)
    expect(layout.midY).toBe(123) // 24 + (222 - 24) / 2
    expect(layout.srcNodes).toEqual([])
    expect(layout.rightLinks).toEqual([])
  })

  it('sizes sources by their share of income', () => {
    const layout = buildFlowLayout({
      totalIncome: 12500,
      incomeSources: [
        { name: 'Salary', amount: 10000 },
        { name: 'Freelance', amount: 2500 },
      ],
      sinks: buildFlowSinks(top5, 5550, 6950),
    })
    // 222 usable minus one 8px gap = 214; 10000 / 12500 * 214 = 171.2; 2500 / 12500 * 214 = 42.8
    expect(layout.srcNodes[0]!.y).toBe(24)
    expect(layout.srcNodes[0]!.h).toBeCloseTo(171.2, 6)
    expect(layout.srcNodes[1]!.y).toBeCloseTo(203.2, 6) // 24 + 171.2 + 8
    expect(layout.srcNodes[1]!.h).toBeCloseTo(42.8, 6)
    for (const link of [...layout.leftLinks, ...layout.rightLinks]) {
      expect(link.d).not.toMatch(/NaN|Infinity/)
    }
    expect(layout.midH).toBeLessThanOrEqual(222)
  })

  it('lays out a deficit year without NaN', () => {
    const layout = buildFlowLayout({
      totalIncome: 1000,
      incomeSources: [{ name: 'Total income', amount: 1000 }],
      sinks: buildFlowSinks([{ name: 'Rent', amount: 1500 }], 1500, -500),
    })
    expect(layout.sinkNodes.map((s) => s.name)).toEqual(['Rent'])
    for (const link of [...layout.leftLinks, ...layout.rightLinks]) {
      expect(link.d).not.toMatch(/NaN|Infinity/)
    }
  })
})

describe('requests', () => {
  it('lists the years with data plus the selected one, ascending and unique', () => {
    expect(availableYearList([2023, 2021, 2023], 2025)).toEqual([2021, 2023, 2025])
    expect(availableYearList([], 2025)).toEqual([2025])
    expect(availableYearList([2025, 2024], 2025)).toEqual([2024, 2025])
  })

  it('asks for enough months to reach January of the previous year', () => {
    const now = new Date(2026, 11, 16) // 16 Dec 2026
    expect(monthsToRequest(2025, now)).toBe(36) // (2026 - 2024) * 12 + 12
    expect(monthsToRequest(2026, now)).toBe(24)
    expect(monthsToRequest(2020, new Date(2026, 2, 1))).toBe(87) // (2026 - 2019) * 12 + 3
    expect(monthsToRequest(2030, now)).toBe(24)
  })

  it('builds the shared query suffix', () => {
    expect(analyticsQuerySuffix(false, null)).toBe('')
    expect(analyticsQuerySuffix(true, null)).toBe('&include_excluded=1')
    expect(analyticsQuerySuffix(false, 7)).toBe('&tagId=7')
    expect(analyticsQuerySuffix(true, 7)).toBe('&include_excluded=1&tagId=7')
  })
})

describe('day drill-down by profile access', () => {
  it('fetches nothing on a Totals only profile, whose day says why with TotalsOnlyNote', () => {
    expect(planDayDrillDown('2025-03-04', 7, true)).toEqual({ kind: 'totals-only' })
  })

  it('fetches the day on a full or read-only profile, with the tag when set', () => {
    // A read-only shared profile is not Totals only: it sees entries, it just cannot edit them.
    expect(planDayDrillDown('2025-03-04', 7, false)).toEqual({
      kind: 'fetch',
      path: '/api/transactions?startDate=2025-03-04&endDate=2025-03-04&type=expense&tag=7&limit=25',
    })
    expect(planDayDrillDown('2025-03-04', null, false)).toEqual({
      kind: 'fetch',
      path: '/api/transactions?startDate=2025-03-04&endDate=2025-03-04&type=expense&limit=25',
    })
  })
})

describe('stripZeroCents', () => {
  it('drops a trailing .00 in any currency the page formats with', () => {
    expect(stripZeroCents(usd(1234))).toBe('$1,234')
    expect(stripZeroCents(usd(1234, 'EUR'))).toBe('€1,234')
    expect(stripZeroCents(usd(1000, 'CHF'))).toBe('CHF\u00a01,000') // Intl puts a no-break space after the code
    expect(stripZeroCents(usd(-5000, 'EUR'))).toBe('-€5,000')
    expect(stripZeroCents(usd(0))).toBe('$0')
  })

  it('leaves zero-decimal currencies and real cents alone', () => {
    expect(stripZeroCents(usd(1235, 'JPY'))).toBe('¥1,235')
    expect(stripZeroCents(usd(1000, 'JPY'))).toBe('¥1,000')
    expect(stripZeroCents(usd(1234.5))).toBe('$1,234.50')
  })
})

describe('countedWindow', () => {
  it('stops a running period at today, and leaves a finished or future one whole', () => {
    const december = { from: '2026-12-01', to: '2026-12-31' }
    expect(countedWindow(december, '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' })
    expect(countedWindow(december, '2026-12-31')).toEqual(december)
    expect(countedWindow(december, '2027-01-02')).toEqual(december)
    expect(countedWindow(december, '2026-11-30')).toEqual(december)
  })
})

describe('monthlyFetchWindow', () => {
  const chart = { from: '2026-02-01', to: '2027-01-31' }
  it('ends today while the period runs', () => {
    expect(
      monthlyFetchWindow({ from: '2026-12-01', to: '2026-12-31' }, chart, '2026-12-15')
    ).toEqual({ from: '2026-02-01', to: '2026-12-15' })
  })
  it('asks for a period not begun whole', () => {
    expect(
      monthlyFetchWindow({ from: '2027-01-01', to: '2027-01-31' }, chart, '2026-12-15')
    ).toEqual(chart)
  })
})
