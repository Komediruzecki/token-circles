/**
 * The sentences of Progress that no scene of the page draws in all their forms: each badge as its
 * panel and its picture say it, the plate at every count, a budget and a streak with a day to go.
 */
import { describe, expect, it } from 'vitest'
import { sealSummary } from '../../../../shared/prints/describe'
import { adviceInput, month, trackedRun, tx } from '../achievements/__tests__/fixtures'
import { buildAdvice } from '../achievements/advice'
import { ACHIEVEMENTS } from '../achievements/definitions'
import { plateLine } from '../prints/copy'
import type { AdviceInput } from '../achievements/advice'
import type { PrintView, ShelfView } from '../prints/shelf'

it('every badge: its name, its rule, and what its picture says', () => {
  expect(ACHIEVEMENTS.map(({ name, rule, share }) => [name, rule, share])).toMatchInlineSnapshot(`
    [
      [
        "First entry",
        "One transaction.",
        "Started tracking my money with Token Circles.",
      ],
      [
        "First import",
        "One completed import.",
        "Imported my first statement into Token Circles.",
      ],
      [
        "First budget",
        "One budget created.",
        "Set my first budget in Token Circles.",
      ],
      [
        "Named everything",
        "A tracked month with nothing left uncategorised.",
        "A whole month, every transaction categorised.",
      ],
      [
        "A goal in sight",
        "One savings goal created.",
        "Set a savings goal in Token Circles.",
      ],
      [
        "A hundred entries",
        "A hundred transactions, all time.",
        "A hundred transactions tracked.",
      ],
      [
        "One month",
        "A tracked month: three or more transactions dated inside it.",
        "Tracked my money for a month.",
      ],
      [
        "A quarter",
        "Three tracked months in a row.",
        "Tracked my money for three months straight.",
      ],
      [
        "Saver x3",
        "Three consecutive months with income above spending.",
        "Three months in a row in the black.",
      ],
      [
        "Held the line",
        "A full month with every budgeted category at or under budget.",
        "A whole month with every budget held.",
      ],
      [
        "Goal reached",
        "One savings goal at 100%.",
        "Reached a savings goal.",
      ],
      [
        "The comeback",
        "A tracked month after a break of two or more, once you had a run of three.",
        "Picked my money back up after a break.",
      ],
      [
        "Clean sweep",
        "A tracked month with everything categorised and every budget held.",
        "A perfect month: everything named, every budget held.",
      ],
      [
        "Reconciled",
        "A tracked month with every transaction reconciled.",
        "A whole month tied out against the bank.",
      ],
      [
        "Ahead of plan",
        "A savings goal reached before its deadline.",
        "Hit a savings goal ahead of schedule.",
      ],
      [
        "The full picture",
        "A tracked month with income, spending and a transfer, all categorised.",
        "A month with the whole picture, not just the spending.",
      ],
      [
        "A thousand entries",
        "A thousand transactions, all time.",
        "A thousand transactions tracked.",
      ],
      [
        "Half a year",
        "Six tracked months in a row.",
        "Tracked my money for six months straight.",
      ],
      [
        "A year",
        "Twelve tracked months in a row.",
        "Tracked my money for a year.",
      ],
      [
        "Saver x6",
        "Six consecutive months with income above spending.",
        "Six months in a row in the black.",
      ],
      [
        "Two years",
        "Twenty-four tracked months in a row.",
        "Tracked my money for two years.",
      ],
      [
        "A perfect year",
        "Twelve months in a row, every one of them in the black.",
        "Twelve months in a row spending less than I earned.",
      ],
      [
        "Six months under",
        "Six months in a row with every budgeted category held.",
        "Six months running, every budget held.",
      ],
      [
        "Rainy day",
        "A savings goal reached worth three months of your own spending.",
        "Saved three months of my own spending.",
      ],
      [
        "Debt free",
        "A loan paid down to nothing.",
        "Paid off a loan, in full.",
      ],
      [
        "Every month of a year",
        "All twelve months of one calendar year, tracked.",
        "Tracked every single month of the year.",
      ],
      [
        "Three years",
        "Thirty-six tracked months in a row.",
        "Tracked my money for three years.",
      ],
      [
        "Five thousand entries",
        "Five thousand transactions, all time.",
        "Five thousand transactions tracked.",
      ],
      [
        "Ten thousand entries",
        "Ten thousand transactions, all time.",
        "Ten thousand transactions tracked.",
      ],
      [
        "Own the stack",
        "Running against your own server, not ours.",
        "Running Token Circles on my own stack.",
      ],
      [
        "Five years",
        "Sixty tracked months in a row.",
        "Tracked my money for five years.",
      ],
      [
        "Ten years",
        "A hundred and twenty tracked months in a row.",
        "A decade of my own financial history, in one place.",
      ],
      [
        "Twenty years",
        "Two hundred and forty tracked months in a row.",
        "Twenty years of tracking my own money.",
      ],
      [
        "Twenty thousand entries",
        "Twenty thousand transactions, all time.",
        "Twenty thousand transactions tracked.",
      ],
    ]
  `)
})

it('how many months finish the plate, from one on it to eleven', () => {
  const lines = Array.from({ length: 11 }, (_, i) =>
    plateLine({ months: i + 1 } as PrintView, { live: true } as ShelfView)
  )
  expect(lines).toMatchInlineSnapshot(`
    [
      "Eleven more tracked months in a row finish it.",
      "Ten more tracked months in a row finish it.",
      "Nine more tracked months in a row finish it.",
      "Eight more tracked months in a row finish it.",
      "Seven more tracked months in a row finish it.",
      "Six more tracked months in a row finish it.",
      "Five more tracked months in a row finish it.",
      "Four more tracked months in a row finish it.",
      "Three more tracked months in a row finish it.",
      "Two more tracked months in a row finish it.",
      "One more tracked month finishes it.",
    ]
  `)
})

it('a copper month in each of two years is said with its year', () => {
  const slot = (spent: number, kept: number) => ({ spent, kept })
  const slots = [slot(100, -5), slot(50, 5), slot(100, -5), ...Array<null>(9).fill(null)]
  expect(sealSummary(slots, '2025-11')).toBe(
    'A seal with 3 of its 12 petals so far, November 2025 to January 2026. November 2025 and January 2026 spent the most, December 2025 the least. The band turns copper for November 2025 and January 2026, which each spent more than came in.'
  )
})

describe('with one day of the month to go', () => {
  const cards = (over: object, streak = 0) =>
    buildAdvice(adviceInput({ today: '2026-09-29', ...over }) as unknown as AdviceInput, streak)
  const budget = {
    ...{ category_id: 1, period: 'monthly', start_date: '2026-09-01', end_date: null },
    created_at: '2026-09-01T00:00:00Z',
  }

  it('a budget passed, and one about to be', () => {
    const more = (amount: number) =>
      cards({ budgets: [{ ...budget, amount }], transactions: month('2026-09', 3, { amount: 60 }) })
        .filter(({ kind }) => kind === 'budget-drift')
        .map(({ row }) => row?.more)
    expect(more(100)).toEqual(['1 day of September to go.'])
    expect(more(181)).toEqual(['1 left for 1 day.'])
  })

  it('a streak that needs the month', () => {
    const transactions = [...trackedRun('2026-08', 3), tx('2026-09-02')]
    const card = cards({ transactions }, 3).find(({ kind }) => kind === 'streak-at-risk')
    expect(card?.row?.say).toBe('1 day left this month')
  })
})
