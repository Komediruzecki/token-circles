/**
 * The facts Getting started reads (core/orientation.ts), built from what the last badge
 * evaluation loaded. Each count comes from the function its own page uses: the tracked months
 * from the badges, the subscriptions from the scan's own window and tick rule, the month and the
 * category from the Progress page's advice. These tests pin that they agree.
 */
import { describe, expect, it } from 'vitest'
import { nextSteps, orientationSteps } from '../../../../shared/orientation'
import { trackedMonthsInYearWindow } from '../../../../shared/trackedMonths'
import { detectSubscriptions } from '../../features/subscriptionDetection'
import { buildAdvice } from '../achievements/advice'
import { evaluateAchievements } from '../achievements/evaluate'
import { orientationFacts } from '../orientation'
import type { EvaluateInput } from '../achievements/evaluate'
import type { AchievementsSnapshot } from '../achievementsStore'
import type { OrientationSource } from '../orientation'

const TODAY = '2026-10-11'

type Row = OrientationSource['transactions'][number]

/** An expense at a shop the scan knows nothing about, unless `over` says otherwise. */
function row(date: string, over: Partial<Row> = {}): Row {
  return {
    date,
    type: 'expense',
    amount: 10,
    category_id: 1,
    reconciled: false,
    description: 'KONZUM ZAGREB',
    ...over,
  }
}

/** `n` entries dated inside `month`, day 3 onwards. */
const entries = (month: string, n: number, over: Partial<Row> = {}): Row[] =>
  Array.from({ length: n }, (_, i) => row(`${month}-${String(3 + i).padStart(2, '0')}`, over))

const categories = [
  { id: 1, name: 'Household' },
  { id: 7, name: 'Groceries' },
  { id: 8, name: 'Rent' },
  { id: 9, name: 'Transport' },
  { id: 10, name: 'Travel' },
]

function source(transactions: Row[], over: Partial<OrientationSource> = {}): OrientationSource {
  return {
    today: TODAY,
    evaluation: evaluateAchievements({
      transactions,
      budgets: [],
      goals: [],
      importLogs: [],
      loans: [],
      selfHosted: false,
      today: TODAY,
    }),
    transactions,
    budgets: [],
    bills: [],
    categories,
    loans: [],
    ...over,
  }
}

/** September 2026, the last full month: it earned 1000 and spent 1263. */
const september = [
  row('2026-09-01', { type: 'income', amount: 1000, category_id: null }),
  row('2026-09-02', { amount: -300, category_id: 7 }),
  row('2026-09-03', { amount: -900, category_id: 8 }),
  row('2026-09-04', { amount: -50, category_id: 9 }),
  row('2026-09-14', { amount: -13, category_id: 1, description: 'NETFLIX.COM' }),
]

const transactions = [
  // Netflix, three months running: a subscription the scan ticks.
  row('2026-07-14', { amount: -13, description: 'NETFLIX.COM' }),
  row('2026-08-14', { amount: -13, description: 'NETFLIX.COM' }),
  ...september,
  // Spotify is a bill already.
  row('2026-08-01', { amount: -11.99, description: 'SPOTIFY' }),
  row('2026-09-01', { amount: -11.99, description: 'SPOTIFY' }),
  // Disney+, three months running, but in 2023: outside the scan's 750 days.
  row('2023-01-03', { amount: -8.99, description: 'DISNEY PLUS' }),
  row('2023-02-03', { amount: -8.99, description: 'DISNEY PLUS' }),
  row('2023-03-03', { amount: -8.99, description: 'DISNEY PLUS' }),
  // Tracked months: June to September 2026, January 2026, and May 2024 (before the year).
  ...entries('2024-05', 3),
  ...entries('2026-06', 3),
  ...entries('2026-07', 2),
  ...entries('2026-08', 1),
  ...entries('2026-01', 3, { category_id: null }),
  // This month: a big trip, and a transfer with no category.
  row('2026-10-02', { amount: -5000, category_id: 10 }),
  row('2026-10-03', { type: 'transfer', amount: -200, category_id: null }),
]

describe('the facts', () => {
  const facts = orientationFacts(
    source(transactions, {
      budgets: [
        {
          category_id: 9,
          amount: 100,
          period: 'monthly',
          start_date: '2026-10-01',
          end_date: null,
          created_at: '2026-10-01T08:00:00Z',
        },
      ],
      bills: [
        { name: 'Rent', category_id: 8 },
        { name: 'Spotify', category_id: null },
      ],
      loans: [{}],
    })
  )

  it('count the tracked months the badges count, in the year window', () => {
    const evaluation = source(transactions).evaluation
    expect(evaluation.trackedMonths).toEqual([
      '2024-05',
      '2026-01',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
    ])
    expect(facts.trackedMonthsInYear).toBe(5)
    expect(facts.trackedMonthsInYear).toBe(
      trackedMonthsInYearWindow(evaluation.trackedMonths, TODAY)
    )
  })

  it("count the subscriptions the scan would tick, inside the scan's window", () => {
    expect(facts.subscriptionsSpotted).toBe(1)
    // Netflix is a subscription, not a bill.
    expect(facts.billsSpotted).toBe(0)
  })

  it('count every entry but transfers, and those without a category', () => {
    expect(facts.entries).toBe(transactions.length - 1)
    // September's income and January's three.
    expect(facts.uncategorised).toBe(4)
  })

  it('count an entry under a category the profile no longer has as without one', () => {
    // Before #384 (July 2026), deleting a category left its entries pointing at it: the
    // Transactions filter the step links to lists them, and circle 1 counts them too.
    const gone = [...transactions, row('2025-02-03', { category_id: 42 })]
    const withGone = orientationFacts(source(gone))
    expect(withGone.uncategorised).toBe(facts.uncategorised + 1)
    expect(withGone.entries).toBe(facts.entries + 1)
  })

  it('name the biggest category with no budget or bill in the last full month', () => {
    // Rent has a bill and Transport a budget; October's trip is not a full month yet.
    expect(facts.topUnbudgeted).toEqual({ categoryId: 7, name: 'Groceries' })
  })

  it('name the last full month when it spent more than it earned', () => {
    expect(facts.heavyMonth).toBe('2026-09')
  })

  it('count the loans', () => {
    expect(facts.loans).toBe(1)
    expect(facts.today).toBe(TODAY)
  })
})

describe('a regular payment the scan proposed', () => {
  // A gym the scan has no name for, monthly, its payee holding digits.
  const gym = ['2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05'].map((date) =>
    row(date, { amount: -29.9, description: 'FIT24 STUDIO', category_id: null })
  )

  it('is counted until it is added as a bill under the name it was proposed under', () => {
    const before = orientationFacts(source(gym))
    expect(before.subscriptionsSpotted).toBe(1)
    // With no category to say it is a subscription, it is a bill, and the step says so.
    expect(before.billsSpotted).toBe(1)
    expect(nextSteps(before).find((s) => s.id === 'review-subscriptions')?.title).toBe(
      'Review the regular payment we spotted'
    )

    const [proposed] = detectSubscriptions(gym, [], { today: TODAY })
    const after = orientationFacts(source(gym, { bills: [{ name: proposed.name }] }))
    expect(after.subscriptionsSpotted).toBe(0)
    expect(nextSteps(after).map((s) => s.id)).not.toContain('review-subscriptions')
  })
})

describe('agreeing with the advice', () => {
  const advice = (list: Row[], budgets: EvaluateInput['budgets'] = []) =>
    buildAdvice({
      transactions: list,
      budgets,
      goals: [],
      importLogs: [],
      loans: [],
      selfHosted: false,
      today: TODAY,
      categories,
      bills: [],
      dismissed: [],
    })

  it('a month the advice calls in the red is the heavy month, and only then', () => {
    const red = advice(transactions).find((card) => card.kind === 'in-the-red')
    expect(red?.id).toBe('in-the-red:2026-09')
    expect(orientationFacts(source(transactions)).heavyMonth).toBe('2026-09')

    const balanced = transactions.filter((t) => t.category_id !== 8)
    expect(advice(balanced).map((card) => card.kind)).not.toContain('in-the-red')
    expect(orientationFacts(source(balanced)).heavyMonth).toBeNull()
  })

  it('a category budgeted only in an earlier month has no budget, and one set this month has', () => {
    // Groceries is spent on in September, the last full month, and in October. Budgets are one row
    // per month, so June's budget for it lapsed: both say Groceries has none.
    const budget = (start_date: string) => ({
      category_id: 7,
      amount: 250,
      period: 'monthly' as const,
      start_date,
      end_date: null,
      created_at: `${start_date}T08:00:00Z`,
    })
    const list = [
      row('2026-09-02', { amount: -300, category_id: 7 }),
      row('2026-10-05', { amount: -40, category_id: 7 }),
    ]
    const unbudgeted = (budgets: EvaluateInput['budgets']) => ({
      advice: advice(list, budgets).find((card) => card.kind === 'unbudgeted-category')?.id ?? null,
      gettingStarted: orientationFacts(source(list, { budgets })).topUnbudgeted,
    })

    expect(unbudgeted([budget('2026-06-01')])).toEqual({
      advice: 'unbudgeted-category:7:2026-10',
      gettingStarted: { categoryId: 7, name: 'Groceries' },
    })
    // Setting October's budget, as the step asks, takes Groceries off both.
    expect(unbudgeted([budget('2026-06-01'), budget('2026-10-01')])).toEqual({
      advice: null,
      gettingStarted: null,
    })
  })

  it('neither offers the catch-all the import filed the rest under, and both say so', () => {
    const withOther = [...categories, { id: 11, name: 'Other' }]
    const list = [
      row('2026-09-02', { amount: -300, category_id: 7 }),
      row('2026-09-03', { amount: -700, category_id: 11 }),
      row('2026-10-02', { amount: -40, category_id: 7 }),
      row('2026-10-03', { amount: -90, category_id: 11 }),
    ]
    const facts = orientationFacts(source(list, { categories: withOther }))
    expect(facts.topUnbudgeted).toEqual({ categoryId: 7, name: 'Groceries', notCounting: 'Other' })
    expect(nextSteps(facts).find((s) => s.id === 'budget-top-category')?.title).toBe(
      'Set a budget for Groceries'
    )
    const card = buildAdvice({
      transactions: list,
      budgets: [],
      goals: [],
      importLogs: [],
      loans: [],
      selfHosted: false,
      today: TODAY,
      categories: withOther,
      bills: [],
      dismissed: [],
    }).find((one) => one.kind === 'unbudgeted-category')
    expect(card).toMatchObject({
      id: 'unbudgeted-category:7:2026-10',
      title: 'Groceries has no budget',
      detail:
        'Not counting Other, it is the biggest thing you spend on with nothing set aside for it.',
    })
  })

  it('a category the profile has no name for is not offered', () => {
    const facts = orientationFacts(source([row('2026-09-02', { amount: -300, category_id: 99 })]))
    expect(facts.topUnbudgeted).toBeNull()
  })
})

describe('the cushion', () => {
  // July to September: 600 a month on Groceries, needed every month, and 200 on Travel, not.
  const months = ['2026-07', '2026-08', '2026-09']
  const spent = months.flatMap((m) => [
    row(`${m}-03`, { type: 'income', amount: 1000, category_id: null, account_id: 1 }),
    row(`${m}-04`, { amount: 600, category_id: 7, account_id: 1, description: `GROCER ${m}` }),
    row(`${m}-05`, { amount: 200, category_id: 10, account_id: 1, description: `TRIP ${m}` }),
  ])
  const accounts = (savings: number) => [
    { id: 1, type: 'giro', balance: 300 },
    { id: 2, type: 'savings', balance: savings },
  ]
  const cushion = (over: Partial<OrientationSource>) =>
    orientationFacts(source(spent, over)).cushionMonths

  it('is the money the person can reach, in months of what they need every month', () => {
    // 300 in the current account all month, and 300 put by, against 600 a month.
    expect(cushion({ accounts: accounts(300) })).toBe(1)
    expect(cushion({ accounts: accounts(150) })).toBeCloseTo(0.75, 6)
  })

  it('brings the step under a month, and takes it away at one', () => {
    const steps = (savings: number) =>
      orientationSteps(orientationFacts(source(spent, { accounts: accounts(savings) })))
    expect(steps(290).find((step) => step.id === 'cushion')).toEqual({
      id: 'cushion',
      title: 'Build a one-month cushion',
      reason: 'The money you can reach covers 29 days of what you need.',
      link: { hash: '#goals', label: 'Goals' },
      article: 'first-cushion',
    })
    expect(steps(300).map((step) => step.id)).not.toContain('cushion')
  })

  it('is read against what is spent while nothing says what is needed, and the step says so', () => {
    // Named in Croatian, so no kind is guessed: all 800 a month counts as needed, unsure.
    const croatian = [
      { id: 7, name: 'Namirnice' },
      { id: 10, name: 'Putovanja' },
    ]
    const facts = orientationFacts(source(spent, { categories: croatian, accounts: accounts(290) }))
    expect(facts.cushionAgainst).toBe('spending')
    // 590 against 800 a month: 22 whole days.
    expect(orientationSteps(facts).find((step) => step.id === 'cushion')?.reason).toBe(
      'The money you can reach covers 22 days of what you spend.'
    )
    // With Groceries needed by its kind, it is what is needed.
    expect(orientationFacts(source(spent, { accounts: accounts(290) })).cushionAgainst).toBe(
      'needs'
    )
  })

  it('is unknown, with no step, when the accounts could not be read or none holds money', () => {
    expect(cushion({ accounts: null })).toBeNull()
    expect(cushion({})).toBeNull()
    expect(cushion({ accounts: [{ id: 3, type: 'ib', balance: 9000 }] })).toBeNull()
  })
})

describe('the source', () => {
  it('is the snapshot the badges were evaluated on', () => {
    // Fails to compile if the store's snapshot stops carrying what the facts read.
    const fromStore = (snapshot: AchievementsSnapshot): OrientationSource => snapshot
    expect(fromStore).toBeTypeOf('function')
  })
})

// Review finding 8: Getting started counted the finds the scan shows as tracked, because it read
// the scan without the charges that pay a bill already.
describe('a subscription whose charges pay a bill of another name', () => {
  const lettings = ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'].map(
    (date, i) =>
      row(date, { id: 70 + i, amount: -950, description: 'BRAMBLE LETTINGS LTD', category_id: 8 })
  )

  it('is not counted, as the scan reads it tracked', () => {
    expect(orientationFacts(source(lettings)).billsSpotted).toBe(1)
    const linked = source(lettings, { billLinks: new Map([[74, 3]]) })
    expect(orientationFacts(linked).billsSpotted).toBe(0)
  })

  it("is not counted when the charges are a loan's", () => {
    const linked = source(lettings, { billLinks: new Map([[74, 'Car loan']]) })
    expect(orientationFacts(linked).billsSpotted).toBe(0)
  })

  it('is not counted while it looks like a bill the person has, which the scan leaves unticked', () => {
    const rent = {
      id: 3,
      name: 'Rent',
      amount: 950,
      frequency: 'monthly',
      due_date: '2026-11-01',
      payee_pattern: null,
      is_active: 1,
    }
    expect(orientationFacts(source(lettings, { bills: [rent] })).billsSpotted).toBe(0)
  })
})
