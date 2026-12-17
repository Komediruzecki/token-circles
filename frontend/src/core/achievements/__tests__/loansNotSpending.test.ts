/**
 * Money lent to or borrowed from people is not spending or income. A row filed under a category
 * that holds loans is on the People page's ledger, and every such category is excluded from
 * totals (shared/categorySchema.ts keeps exclude_from_totals on while holds_loans is), so the
 * Dashboard counts it in no income or spending total (shared/dataScope.ts). The badges, the
 * advice, the year in review, the prints and the circles read the same rule: each case below
 * compares a profile with loan rows to the same profile without them. Every amount is invented.
 */
import { describe, expect, it } from 'vitest'
import { guidanceFacts } from '../../../../../shared/guidance/facts'
import { shelfView } from '../../prints/shelf'
import { buildAdvice } from '../advice'
import { evaluateAchievements } from '../evaluate'
import { biggestUnbudgeted, monthInTheRed } from '../monthFacts'
import { buildYearReview } from '../review'
import { input } from './fixtures'
import type { EvaluateInput } from '../evaluate'

type Tx = EvaluateInput['transactions'][number]

const FOOD = 1
const SALARY = 9
const LENT = 20
const PAID_BACK = 21

/** A loan category as the People ledger stores one, in the Worker's 1 and 0 or in booleans. */
const CATEGORIES = [
  { id: FOOD, name: 'Food', type: 'expense', exclude_from_totals: 0, holds_loans: 0 },
  { id: SALARY, name: 'Salary', type: 'income', exclude_from_totals: 0, holds_loans: 0 },
  { id: LENT, name: 'Lent out', type: 'expense', exclude_from_totals: 1, holds_loans: 1 },
  {
    id: PAID_BACK,
    name: 'Paid back',
    type: 'income',
    exclude_from_totals: true,
    holds_loans: true,
  },
]

const TODAY = '2026-09-07'
const MONTHS = ['2026-06', '2026-07', '2026-08']

const row = (date: string, type: Tx['type'], amount: number, category_id: number): Tx => ({
  date,
  type,
  amount: type === 'expense' ? -amount : amount,
  category_id,
  reconciled: false,
})

/** Pay of 2,000 and 1,200 on food: a month that keeps 800. */
const ownMonth = (m: string): Tx[] => [
  row(`${m}-01`, 'income', 2000, SALARY),
  row(`${m}-05`, 'expense', 400, FOOD),
  row(`${m}-12`, 'expense', 400, FOOD),
  row(`${m}-19`, 'expense', 400, FOOD),
]

/** 1,500 lent to a friend on the 20th: more than the month kept, if it were spending. */
const lentIn = (m: string): Tx => row(`${m}-20`, 'expense', 1500, LENT)

const own = MONTHS.flatMap(ownMonth)
const withLending = [...own, ...MONTHS.map(lentIn)]

const ids = (r: ReturnType<typeof evaluateAchievements>) => r.earned.map((e) => e.id)

describe('the badges', () => {
  it('count a month that lent a friend more than it kept as a saving month', () => {
    const plain = evaluateAchievements(input({ transactions: own, today: TODAY }))
    const lending = evaluateAchievements(
      input({ transactions: withLending, today: TODAY, categories: CATEGORIES })
    )
    expect(ids(plain)).toContain('saver-x3')
    expect(ids(lending)).toEqual(ids(plain))
  })

  it('do not count money paid back as income', () => {
    // Food only, and 1,000 paid back each month: no month earned anything.
    const months = MONTHS.flatMap((m) => [
      row(`${m}-05`, 'expense', 300, FOOD),
      row(`${m}-06`, 'expense', 300, FOOD),
      row(`${m}-07`, 'expense', 300, FOOD),
      row(`${m}-25`, 'income', 1000, PAID_BACK),
    ])
    const r = evaluateAchievements(
      input({ transactions: months, today: TODAY, categories: CATEGORIES })
    )
    expect(ids(r)).not.toContain('saver-x3')
  })

  it('measure three months of spending without the lending, for Rainy day', () => {
    // 1,200 a month is spent; with the lending it would read 2,700, and 3,700 would be short.
    const goals = [
      {
        name: 'Cushion',
        target_amount: 3700,
        current_amount: 3700,
        created_at: '2026-06-01',
        deadline: null,
      },
    ]
    const r = evaluateAchievements(
      input({ transactions: withLending, goals, today: TODAY, categories: CATEGORIES })
    )
    expect(ids(r)).toContain('rainy-day')
  })

  it('still count a loan row as an entry: tracked months and the volume badges see it', () => {
    const lendingOnly = MONTHS.flatMap((m) =>
      [3, 4, 5].map((d) => row(`${m}-0${d}`, 'expense', 50, LENT))
    )
    const r = evaluateAchievements(
      input({ transactions: lendingOnly, today: TODAY, categories: CATEGORIES })
    )
    expect(r.trackedMonths).toEqual(MONTHS)
    expect(ids(r)).toContain('a-quarter')
  })
})

describe('the advice', () => {
  const thisMonth = [
    row('2026-09-02', 'expense', 50, FOOD),
    row('2026-09-03', 'expense', 500, LENT),
  ]
  const advice = () =>
    buildAdvice({
      ...input({ transactions: [...withLending, ...thisMonth], today: TODAY }),
      categories: CATEGORIES,
      bills: [],
      dismissed: [],
    })

  it('does not call a month in the red because of what it lent', () => {
    expect(advice().map((a) => a.id)).not.toContain('in-the-red:2026-08')
  })

  it('names the biggest category spent on, never a loan category', () => {
    const unbudgeted = advice().filter((a) => a.kind === 'unbudgeted-category')
    expect(unbudgeted.map((a) => a.id)).toEqual([`unbudgeted-category:${FOOD}:2026-09`])
  })

  it('reads the same in the month facts Getting started shares', () => {
    const august = withLending.filter((t) => t.date.startsWith('2026-08'))
    expect(monthInTheRed(august, CATEGORIES)).toBeNull()
    expect(biggestUnbudgeted(august, '2026-08', [], [], CATEGORIES)).toEqual({
      categoryId: FOOD,
      spent: 1200,
    })
  })
})

describe('the year in review', () => {
  it('leaves the lending out of what went out, and out of the biggest category', () => {
    const plain = buildYearReview({ transactions: own, today: TODAY })
    const lending = buildYearReview({
      transactions: withLending,
      today: TODAY,
      categories: CATEGORIES,
    })
    expect(lending).toMatchObject({
      income: 6000,
      expenses: 3600,
      saved: 2400,
      topCategory: { id: FOOD, total: 3600 },
      bestMonth: plain.bestMonth,
      trackedMonths: 3,
    })
    // Still entries: the count is of rows, not of money.
    expect(lending.entries).toBe(plain.entries + 3)
  })
})

describe('the prints', () => {
  it('engrave the same petals and band with the lending as without it', () => {
    const tracked = MONTHS
    const plain = shelfView({ transactions: own, trackedMonths: tracked, today: TODAY })
    const lending = shelfView({
      transactions: withLending,
      trackedMonths: tracked,
      today: TODAY,
      categories: CATEGORIES,
    })
    expect(lending.plate?.slots).toEqual(plain.plate?.slots)
    // Without the rule a month that lent 1,500 kept less than nothing: copper on the band.
    expect(lending.plate?.slots.slice(0, 3).every((s) => s !== null && s.kept > 0)).toBe(true)
  })
})

describe('the circles', () => {
  it('average income and spending without the lending or what came back', () => {
    const base = { today: TODAY, region: 'EU27' as const, accounts: null, categories: CATEGORIES }
    const plain = guidanceFacts({ ...base, transactions: own })
    const lending = guidanceFacts({
      ...base,
      transactions: [
        ...withLending,
        ...MONTHS.map((m) => row(`${m}-28`, 'income', 700, PAID_BACK)),
      ],
    })
    expect(plain.spending).toBe(1200)
    expect(lending.spending).toBe(plain.spending)
    expect(lending.income).toBe(plain.income)
    expect(lending.essentials).toBe(plain.essentials)
  })
})
