import { describe, expect, it } from 'vitest'
import { slots } from '../../richText'
import { buildAdvice } from '../advice'
import { parseDismissed, serializeRecords } from '../records'
import { adviceInput, month, tx } from './fixtures'
import type { AdviceInput } from '../advice'

const make = (over: Record<string, unknown> = {}): AdviceInput =>
  adviceInput(over) as unknown as AdviceInput
const kinds = (cards: ReturnType<typeof buildAdvice>): string[] => cards.map((c) => c.kind)

/** September's Food budget; the fixtures' today is 2026-09-07. */
const MONTHLY = {
  category_id: 1,
  amount: 100,
  period: 'monthly' as const,
  start_date: '2026-09-01',
  end_date: null,
  created_at: '2026-09-01T00:00:00Z',
}

describe('buildAdvice', () => {
  it('says nothing about an empty profile', () => {
    expect(buildAdvice(make())).toEqual([])
  })

  it('flags a budgeted category already over budget, naming both figures', () => {
    const cards = buildAdvice(
      make({ budgets: [MONTHLY], transactions: month('2026-09', 3, { amount: 60 }) })
    )
    const drift = cards.find((c) => c.kind === 'budget-drift')
    expect(drift).toBeDefined()
    expect(drift!.tone).toBe('warn')
    expect(drift!.figure).toBe('180 of 100')
    expect(drift!.title).toContain('Food')
    expect(drift!.link?.page).toBe('budgets')
  })

  it('leaves a category comfortably inside its budget alone', () => {
    const cards = buildAdvice(
      make({ budgets: [MONTHLY], transactions: [tx('2026-09-02', { amount: 3 })] })
    )
    expect(kinds(cards)).not.toContain('budget-drift')
  })

  it('flags a goal that will miss its deadline at the pace so far', () => {
    const goals = [
      {
        name: 'New bike',
        target_amount: 1200,
        current_amount: 200,
        deadline: '2026-12-31',
        created_at: '2026-01-01T00:00:00Z',
      },
    ]
    const card = buildAdvice(make({ goals })).find((c) => c.kind === 'goal-pace')
    expect(card).toBeDefined()
    expect(card!.title).toContain('New bike')
    expect(card!.link?.page).toBe('goals')
  })

  it('says nothing about a goal already funded', () => {
    const goals = [
      {
        name: 'Done',
        target_amount: 500,
        current_amount: 500,
        deadline: '2026-12-31',
        created_at: '2026-01-01T00:00:00Z',
      },
    ]
    expect(kinds(buildAdvice(make({ goals })))).not.toContain('goal-pace')
  })

  it('flags the last finished month in the red, never the month in progress', () => {
    const cards = buildAdvice(
      make({
        transactions: [
          ...month('2026-08', 3, { amount: 900 }),
          tx('2026-08-25', { type: 'income', amount: 100 }),
          ...month('2026-09', 3, { amount: 900 }),
        ],
      })
    )
    const red = cards.find((c) => c.kind === 'in-the-red')
    expect(red!.title).toContain('August 2026')
  })

  it('links a month in the red to its lesson, and no other card to an article', () => {
    const cards = buildAdvice(
      make({
        transactions: [
          ...month('2026-08', 3, { amount: 900 }),
          tx('2026-08-25', { type: 'income', amount: 100 }),
          ...month('2026-09', 3, { amount: 900 }),
          tx('2026-09-20', { category_id: null }),
        ],
      })
    )
    expect(cards.map((c) => c.kind)).toEqual(
      expect.arrayContaining(['in-the-red', 'uncategorised'])
    )
    for (const card of cards) {
      expect(card.article).toBe(card.kind === 'in-the-red' ? 'red-month' : undefined)
    }
  })

  it('counts uncategorised entries in the current month only', () => {
    const cards = buildAdvice(
      make({
        transactions: [
          ...month('2026-09', 3),
          tx('2026-09-20', { category_id: null }),
          tx('2026-05-04', { category_id: null }),
        ],
      })
    )
    expect(cards.find((c) => c.kind === 'uncategorised')!.figure).toBe('1 entry to categorise')
    // Spelled as the circle line under it on Progress spells it ("Counts toward ..."), and as
    // most of the app's copy does.
    // One entry is "it".
    expect(cards.find((c) => c.kind === 'uncategorised')!.detail).toBe(
      'Categorise it and this month counts toward "Named everything".'
    )
    const two = buildAdvice(
      make({
        transactions: [
          ...month('2026-09', 3),
          tx('2026-09-20', { category_id: null }),
          tx('2026-09-21', { category_id: null }),
        ],
      })
    )
    expect(two.find((c) => c.kind === 'uncategorised')!.detail).toBe(
      'Categorise them and this month counts toward "Named everything".'
    )
  })

  it('names one uncategorised entry as one, with a unit beside its count', () => {
    const cards = buildAdvice(
      make({ transactions: [...month('2026-09', 3), tx('2026-09-20', { category_id: null })] })
    )
    const card = cards.find((c) => c.kind === 'uncategorised')!
    expect(card.title).toBe('One entry has no category')
    expect(card.figure).toBe('1 entry to categorise')
  })

  it('names several uncategorised entries with their count and unit', () => {
    const cards = buildAdvice(
      make({
        transactions: [...month('2026-09', 3), ...month('2026-09', 3, { category_id: null })],
      })
    )
    const card = cards.find((c) => c.kind === 'uncategorised')!
    expect(card.title).toBe('Some entries have no category')
    expect(card.figure).toBe('3 entries to categorise')
  })

  it('warns a streak is at risk late in a month with too few entries', () => {
    const cards = buildAdvice(
      make({
        transactions: [...month('2026-07', 3), ...month('2026-08', 3), tx('2026-09-02')],
        today: '2026-09-26',
      }),
      2
    )
    const risk = cards.find((c) => c.kind === 'streak-at-risk')
    expect(risk!.figure).toBe('2 entries to go')
  })

  it('does not nag early in the month', () => {
    const cards = buildAdvice(
      make({ transactions: [...month('2026-08', 3), tx('2026-09-02')], today: '2026-09-04' }),
      2
    )
    expect(kinds(cards)).not.toContain('streak-at-risk')
  })

  it('suppresses streak-at-risk and write-actionable advice on read-only profiles', () => {
    const cards = buildAdvice(
      make({
        today: '2026-09-26',
        budgets: [MONTHLY],
        transactions: [
          ...month('2026-07', 3),
          ...month('2026-08', 3, { amount: 900 }),
          tx('2026-08-25', { type: 'income', amount: 100 }),
          tx('2026-09-02', { amount: 150, category_id: 1 }),
          tx('2026-09-05', { amount: 40, category_id: null }),
        ],
        readOnly: true,
      }),
      2
    )
    expect(kinds(cards)).not.toContain('streak-at-risk')
    expect(kinds(cards)).not.toContain('uncategorised')
    expect(kinds(cards)).not.toContain('unbudgeted-category')
    expect(kinds(cards)).toContain('budget-drift')
    expect(kinds(cards)).toContain('in-the-red')
  })

  it('names the biggest category with no budget behind it', () => {
    const cards = buildAdvice(
      make({ transactions: month('2026-09', 3, { amount: 40, category_id: 2 }) })
    )
    const card = cards.find((c) => c.kind === 'unbudgeted-category')
    expect(card!.id).toBe('unbudgeted-category:2:2026-09')
    expect(card!.title).toContain('Transport')
    expect(card!.figure).toBe('120')
  })

  it('keeps hiding that card when it was dismissed under its old name', () => {
    // Before the kind was named for what it flags, its id began unbudgeted-subscription.
    const stored = serializeRecords([], ['unbudgeted-subscription:2:2026-09', 'in-the-red:2026-08'])
    const dismissed = parseDismissed(stored)
    expect(dismissed).toEqual(['unbudgeted-category:2:2026-09', 'in-the-red:2026-08'])

    const cards = buildAdvice(
      make({ transactions: month('2026-09', 3, { amount: 40, category_id: 2 }), dismissed })
    )
    expect(kinds(cards)).not.toContain('unbudgeted-category')
  })

  it('ranks warnings first and drops what the user dismissed', () => {
    const args = {
      budgets: [MONTHLY],
      transactions: [
        ...month('2026-09', 3, { amount: 60 }),
        tx('2026-09-20', { category_id: null }),
      ],
    }
    const all = buildAdvice(make(args))
    expect(all[0].tone).toBe('warn')
    expect(all.length).toBeGreaterThan(1)
    const after = buildAdvice(make({ ...args, dismissed: [all[0].id] }))
    expect(after.map((c) => c.id)).not.toContain(all[0].id)
  })

  it('gives every card an id that is the same on a second run', () => {
    const args = {
      transactions: [...month('2026-09', 3), tx('2026-09-20', { category_id: null })],
    }
    expect(buildAdvice(make(args)).map((c) => c.id)).toEqual(
      buildAdvice(make(args)).map((c) => c.id)
    )
  })
})

describe('buildAdvice: the circle each card serves', () => {
  it('names Clear picture, Paying your way or Breathing room for each kind', () => {
    const goals = [
      {
        name: 'New bike',
        target_amount: 1200,
        current_amount: 200,
        deadline: '2026-12-31',
        created_at: '2026-01-01T00:00:00Z',
      },
    ]
    const runs = [
      buildAdvice(make({ budgets: [MONTHLY], transactions: month('2026-09', 3, { amount: 60 }) })),
      buildAdvice(make({ goals })),
      buildAdvice(
        make({
          transactions: [
            ...month('2026-08', 3, { amount: 900 }),
            tx('2026-08-25', { type: 'income', amount: 100 }),
            ...month('2026-09', 3, { amount: 900 }),
          ],
        })
      ),
      buildAdvice(
        make({ transactions: [...month('2026-09', 3), tx('2026-09-20', { category_id: null })] })
      ),
      buildAdvice(
        make({
          transactions: [...month('2026-07', 3), ...month('2026-08', 3), tx('2026-09-02')],
          today: '2026-09-26',
        }),
        2
      ),
      buildAdvice(make({ transactions: month('2026-09', 3, { amount: 40, category_id: 2 }) })),
    ]
    const circles = new Map<string, Set<number>>()
    for (const c of runs.flat())
      circles.set(c.kind, (circles.get(c.kind) ?? new Set()).add(c.circle))
    expect(Object.fromEntries([...circles].map(([kind, set]) => [kind, [...set]]))).toEqual({
      uncategorised: [1],
      'streak-at-risk': [1],
      'in-the-red': [2],
      'budget-drift': [2],
      'unbudgeted-category': [2],
      'goal-pace': [3],
    })
  })
})

/**
 * Budgets are stored one row per month: Set Budget, Allocate and Copy last month each write a row
 * whose start_date is the month's first day and whose end_date is empty, in both runtimes. The
 * Budgets page reads a month's rows by start_date (GET /api/budgets/summary, budgetsSummary).
 */
describe('buildAdvice: which budget a month is judged against', () => {
  const row = (start: string, amount: number, created = `${start}T08:00:00Z`) => ({
    category_id: 3,
    amount,
    period: 'monthly' as const,
    start_date: start,
    end_date: null,
    created_at: created,
  })
  // One row per month, June to October, each with an empty end_date, against 640.25 spent in
  // October. Read without their month, they raise five "Apartment is over budget" cards.
  const HISTORY = [
    row('2026-06-01', 80.5),
    row('2026-07-01', 150),
    row('2026-08-01', 150),
    row('2026-09-01', 200),
    row('2026-10-01', 300),
  ]
  const apartment = (over: Record<string, unknown> = {}) =>
    make({
      today: '2026-10-28',
      categories: [{ id: 3, name: 'Apartment' }],
      budgets: HISTORY,
      transactions: [
        tx('2026-10-01', { amount: 500, category_id: 3 }),
        tx('2026-10-15', { amount: 140.25, category_id: 3 }),
      ],
      ...over,
    })

  it('raises one over-budget card per category, against the row for this month', () => {
    const drift = buildAdvice(apartment()).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['640.25 of 300'])
  })

  it('does not judge this month against a budget set only for an earlier month', () => {
    const cards = buildAdvice(apartment({ budgets: HISTORY.slice(0, 4) }))
    expect(kinds(cards)).not.toContain('budget-drift')
  })

  it('ignores a row already written for next month', () => {
    const drift = buildAdvice(
      apartment({ budgets: [row('2026-10-01', 300), row('2026-11-01', 200)] })
    ).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['640.25 of 300'])
  })

  it('takes the latest of two rows saved for the same month', () => {
    const drift = buildAdvice(
      apartment({
        budgets: [
          row('2026-10-01', 400, '2026-10-02T08:00:00Z'),
          row('2026-10-01', 300, '2026-10-09T08:00:00Z'),
        ],
      })
    ).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['640.25 of 300'])
  })

  it('breaks a tie in saved time by the row saved last, whatever order the list is in', () => {
    // D1 stores created_at to the second, so two rows saved in one second tie on it. The Worker
    // lists budgets newest id first; the higher id is the one saved last.
    const at = '2026-10-09T08:00:00Z'
    const drift = buildAdvice(
      apartment({
        budgets: [
          { ...row('2026-10-01', 300, at), id: 9 },
          { ...row('2026-10-01', 400, at), id: 7 },
        ],
      })
    ).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['640.25 of 300'])
  })

  it('takes the row saved last even when the other starts later in the month', () => {
    // The Budgets page and Allocate take the row saved last for the month, whatever day it starts.
    const drift = buildAdvice(
      apartment({
        budgets: [
          row('2026-10-15', 400, '2026-10-02T08:00:00Z'),
          row('2026-10-01', 300, '2026-10-09T08:00:00Z'),
        ],
      })
    ).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['640.25 of 300'])
  })

  it('names a category whose budget lapsed as having none this month', () => {
    const cards = buildAdvice(apartment({ budgets: [row('2026-06-01', 80.5)] }))
    const card = cards.find((c) => c.kind === 'unbudgeted-category')
    expect(card?.title).toBe('Apartment has no budget')
    expect(card?.figure).toBe('640.25')
  })
})

describe('buildAdvice: one card per thing to say', () => {
  it('collapses two cards that say the same thing into one', () => {
    const goal = {
      name: 'New bike',
      target_amount: 1200,
      current_amount: 100,
      deadline: '2026-12-31',
      created_at: '2026-01-01T00:00:00Z',
    }
    const cards = buildAdvice(make({ goals: [goal, { ...goal, current_amount: 50 }] }))
    expect(cards.filter((c) => c.kind === 'goal-pace')).toHaveLength(1)
  })

  it('keeps two categories that share a name apart, so dismissing one leaves the other', () => {
    const food = (category_id: number) => ({ ...MONTHLY, category_id })
    const args = {
      categories: [
        { id: 1, name: 'Food' },
        { id: 5, name: 'Food' },
      ],
      budgets: [food(1), food(5)],
      transactions: [
        ...month('2026-09', 3, { amount: 60, category_id: 1 }),
        ...month('2026-09', 3, { amount: 70, category_id: 5 }),
      ],
    }
    const drift = buildAdvice(make(args)).filter((c) => c.kind === 'budget-drift')
    expect(drift.map((c) => c.figure)).toEqual(['210 of 100', '180 of 100'])
    const after = buildAdvice(make({ ...args, dismissed: [drift[0].id] }))
    expect(after.filter((c) => c.kind === 'budget-drift').map((c) => c.figure)).toEqual([
      '180 of 100',
    ])
  })

  it('keeps a collapsed card dismissed, with nothing behind it', () => {
    const goal = {
      name: 'New bike',
      target_amount: 1200,
      current_amount: 100,
      deadline: '2026-12-31',
      created_at: '2026-01-01T00:00:00Z',
    }
    const args = { goals: [goal, { ...goal, current_amount: 50 }] }
    const [card] = buildAdvice(make(args)).filter((c) => c.kind === 'goal-pace')
    const after = buildAdvice(make({ ...args, dismissed: [card.id] }))
    expect(kinds(after)).not.toContain('goal-pace')
  })

  it('says only the last finished month was in the red, however many before it were', () => {
    const red = (m: string) => [
      ...month(m, 3, { amount: 900 }),
      tx(`${m}-25`, { type: 'income', amount: 100 }),
    ]
    const cards = buildAdvice(
      make({
        today: '2026-10-28',
        transactions: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].flatMap(red),
      })
    )
    const reds = cards.filter((c) => c.kind === 'in-the-red')
    expect(reds.map((c) => c.title)).toEqual(['September 2026 spent more than it earned'])
  })

  it('puts a warning about this month before one about a finished month', () => {
    const cards = buildAdvice(
      make({
        today: '2026-09-20',
        budgets: [MONTHLY],
        transactions: [
          // August: 2,700 out, 100 in, so 2,600 in the red.
          ...month('2026-08', 3, { amount: 900 }),
          tx('2026-08-25', { type: 'income', amount: 100 }),
          // September: Food 120 against a budget of 100, so 20 over.
          ...month('2026-09', 3, { amount: 40 }),
        ],
      })
    )
    expect(kinds(cards).slice(0, 2)).toEqual(['budget-drift', 'in-the-red'])
  })

  it('formats money with the formatter it is given, and counts as counts', () => {
    const cards = buildAdvice(
      make({
        money: (n: number) => `EUR ${n.toFixed(2)}`,
        budgets: [MONTHLY],
        transactions: [
          ...month('2026-09', 3, { amount: 60 }),
          tx('2026-09-20', { category_id: null }),
        ],
      })
    )
    expect(cards.find((c) => c.kind === 'budget-drift')!.figure).toBe('EUR 180.00 of EUR 100.00')
    expect(cards.find((c) => c.kind === 'uncategorised')!.figure).toBe('1 entry to categorise')
  })
})

/**
 * The Budgets card shows a budget's amount, and what is left as the amount less what was spent. The
 * summary also works out a budget with rollover (effective_budget), but no page shows it, so advice
 * judges by the amount, as the card does: Food at 350 of 300 reads as over on Budgets, and here.
 */
describe('buildAdvice: a budget with rollover', () => {
  const row = (start: string, amount: number, over: Record<string, unknown> = {}) => ({
    category_id: 1,
    amount,
    period: 'monthly' as const,
    start_date: start,
    end_date: null,
    created_at: `${start}T08:00:00Z`,
    ...over,
  })
  const drift = (budgets: unknown[], spentInSeptember: number) =>
    buildAdvice(
      make({
        today: '2026-09-28',
        budgets,
        transactions: [
          tx('2026-08-10', { amount: 200 }),
          tx('2026-09-10', { amount: spentInSeptember }),
        ],
      })
    ).filter((c) => c.kind === 'budget-drift')

  it('judges spending against the amount the Budgets card shows, not what rolled over', () => {
    // August: 300 budgeted, 200 spent, so 100 would roll into September's 300.
    const budgets = [
      row('2026-08-01', 300, { rollover_enabled: true }),
      row('2026-09-01', 300, { rollover_enabled: true }),
    ]
    expect(drift(budgets, 350).map((c) => c.figure)).toEqual(['350 of 300'])
  })

  it('leaves out a manual rollover too', () => {
    const budgets = [
      row('2026-09-01', 100, { rollover_enabled: 1, rollover_amount: 25, rollover_used: 10 }),
    ]
    expect(drift(budgets, 110).map((c) => c.figure)).toEqual(['110 of 100'])
  })
})

/**
 * "Running hot" is the month-end forecast Budgets shows (shared/budgetForecast.ts): spent so far,
 * the category's bills still due, and the pace of the rest. It carried everything spent forward,
 * so rent paid once on the 1st, at exactly its budget, read "At this pace Housing finishes the
 * month above its budget" on the 7th.
 */
describe('buildAdvice: a budget with bills', () => {
  const budget = (category_id: number, amount: number) => ({
    category_id,
    amount,
    period: 'monthly' as const,
    start_date: '2026-09-01',
    end_date: null,
    created_at: '2026-09-01T00:00:00Z',
  })
  const rent = (category_id: number) => ({
    category_id,
    amount: 900,
    frequency: 'monthly',
    due_date: '2026-05-01',
    last_paid_date: '2026-09-01',
    is_active: 1,
    name: 'Sample Lettings',
  })
  const drift = (over: Record<string, unknown>) =>
    buildAdvice(make(over)).filter((c) => c.kind === 'budget-drift')

  it('says nothing of rent paid once at exactly its budget, whatever its category is called', () => {
    for (const name of ['Housing', 'Najam']) {
      const cards = drift({
        categories: [{ id: 3, name }],
        budgets: [budget(3, 900)],
        bills: [rent(3)],
        transactions: [tx('2026-09-01', { amount: 900, category_id: 3 })],
      })
      expect(cards, name).toEqual([])
    }
  })

  it('carries spending forward that no bill explains, whatever its category is called', () => {
    // 300 of a 600 budget given to Parents by the 7th: 1,329 by the month's end at that pace.
    const cards = drift({
      categories: [{ id: 4, name: 'Parents' }],
      budgets: [budget(4, 600)],
      transactions: [tx('2026-09-02', { amount: 300, category_id: 4 })],
    })
    expect(cards.map((c) => c.title)).toEqual(['Parents is running hot'])
    expect(cards[0]!.detail).toBe(
      'Parents is on course for 1285.71 by the month’s end, above its budget.'
    )
  })

  it('counts a bill still due this month in full, once', () => {
    // 20 spent, and a 90 bill due on the 20th: 110 of a 100 budget by the month's end.
    const cards = drift({
      categories: [{ id: 5, name: 'Utilities' }],
      budgets: [budget(5, 100)],
      bills: [{ ...rent(5), amount: 90, due_date: '2026-05-20', last_paid_date: '2026-08-20' }],
      transactions: [tx('2026-09-02', { amount: 5, category_id: 5 })],
    })
    expect(cards.map((c) => c.title)).toEqual(['Utilities is running hot'])
  })
})

describe("the same advice as Progress's row", () => {
  /** The places the row leaves for its figure and for what is over (core/richText.ts). */
  const { amount, over } = slots('amount', 'over')
  const row = (given: Record<string, unknown>, streak = 0) =>
    buildAdvice(make({ whole: (n: number) => `€${Math.round(n)}`, ...given }), streak)[0]?.row

  it('says a budget heading over its limit, and what is left of it', () => {
    // 60 by the 7th of a 30-day month, at a pace of about 257.
    const hot = row({
      budgets: [{ ...MONTHLY, amount: 200 }],
      transactions: month('2026-09', 3, { amount: 20 }),
    })
    expect(hot).toMatchObject({
      name: 'Food',
      amount: '€60',
      says: `${amount} of €200`,
      say: `On course for €257, ${over}`,
      over: '€57 over',
      more: '€140 left for 23 days.',
      gauge: { spent: 60, limit: 200 },
    })
    expect(hot!.gauge!.ahead).toBeCloseTo(257.14, 1)
  })

  it('says how far past a budget is, never by 0', () => {
    const transactions = [...month('2026-09', 2, { amount: 50 }), tx('2026-09-03', { amount: 0.2 })]
    expect(row({ budgets: [MONTHLY], transactions })).toEqual({
      name: 'Food',
      amount: '€100',
      says: `${amount} of €100`,
      over: '€1 over',
      more: '23 days of September to go.',
      gauge: { spent: 100.2, limit: 100, ahead: null },
    })
  })

  it('has one for every kind of advice', () => {
    const goals = [
      {
        name: 'New bike',
        target_amount: 1200,
        current_amount: 200,
        deadline: '2026-12-31',
        created_at: '2026-01-01T00:00:00Z',
      },
    ]
    expect(row({ goals })).toMatchObject({
      name: 'New bike',
      amount: '€25',
      says: `${amount} of €334 a month`,
      over: 'Set to miss December 2026',
      more: '€1000 to go in 3 months.',
    })
    expect(row({ transactions: month('2026-08', 3, { amount: 60 }) })).toMatchObject({
      name: 'August 2026',
      amount: '€180',
      says: `${amount} more out than in`,
      say: '€0 came in, €180 was spent',
    })
    expect(
      row({ transactions: month('2026-09', 3, { amount: 60, category_id: null }) })
    ).toMatchObject({ name: 'No category', amount: '3 entries', say: 'September 2026' })
    expect(row({ transactions: month('2026-09', 3, { amount: 60 }) })).toMatchObject({
      name: 'Food',
      amount: '€180',
      say: 'No budget yet',
      more: 'Your biggest spending without a budget.',
    })
    expect(row({ today: '2026-09-30', transactions: [] }, 14)).toMatchObject({
      name: '14 months in a row',
      amount: '3 entries',
      says: `${amount} to go`,
      say: 'Last day of the month',
    })
  })
})

/** What Progress' rows leave out: the sentence under a title and the figure beside it. */
describe('advice in words', () => {
  const said = (kind: string, over: Record<string, unknown>) => {
    const card = buildAdvice(make(over)).find((c) => c.kind === kind)!
    return [card.title, card.detail, card.figure, card.row.more]
  }

  it('a budget spent past, on the last day of its month', () => {
    const over = { budgets: [MONTHLY], transactions: month('2026-09', 3, { amount: 60 }) }
    expect(said('budget-drift', { ...over, today: '2026-09-30' })).toEqual([
      'Food is over budget',
      'You have spent more on Food this month than the budget allows.',
      '180 of 100',
      'The last day of September.',
    ])
  })

  it('a goal that will miss its date', () => {
    const bike = {
      ...{ name: 'New bike', target_amount: 1200, current_amount: 240 },
      ...{ deadline: '2026-12-31', created_at: '2026-01-01T00:00:00Z' },
    }
    expect(said('goal-pace', { goals: [bike] })).toEqual([
      'New bike will miss its date',
      'Reaching it by December 2026 needs more each month than you have been putting aside.',
      '320 a month, 30 so far',
      '960 to go in 3 months.',
    ])
  })

  it('a month in the red', () => {
    const transactions = [
      ...month('2026-08', 3, { amount: 900 }),
      tx('2026-08-25', { type: 'income', amount: 100 }),
    ]
    expect(said('in-the-red', { transactions })).toEqual([
      'August 2026 spent more than it earned',
      'A month in the red breaks a saving streak. Worth a look at where it went.',
      '2600 over',
      'A month in the red breaks a saving streak.',
    ])
  })

  it('the biggest category without a budget, and the catch-all left out of the count', () => {
    const categories = [
      { id: 1, name: 'Food', type: 'expense' },
      { id: 2, name: 'Other', type: 'expense' },
    ]
    const food = month('2026-09', 3, { amount: 60 })
    expect(said('unbudgeted-category', { categories, transactions: food })).toEqual([
      'Food has no budget',
      'It is the biggest thing you spend on with nothing set aside for it.',
      '180',
      'Your biggest spending without a budget.',
    ])
    const more = month('2026-09', 3, { amount: 90, category_id: 2 })
    expect(said('unbudgeted-category', { categories, transactions: [...food, ...more] })).toEqual([
      'Food has no budget',
      'Not counting Other, it is the biggest thing you spend on with nothing set aside for it.',
      '180',
      'Not counting Other, your biggest spending without a budget.',
    ])
  })
})
