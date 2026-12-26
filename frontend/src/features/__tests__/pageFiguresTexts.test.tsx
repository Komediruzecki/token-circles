/**
 * What Budgets, Goals, Portfolio, Bills and Categories say of their figures, in words: each sentence in
 * English, and no plain word left in the test language. Which sentence comes when is held by the tests
 * of each page's figures; the circle of a bill keeps its id when the language changes. Invented figures.
 */
import { For } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { notYourSignUp } from '../../../../shared/confirmLinkSignIn'
import { KIND_LABELS, KINDS } from '../../../../shared/guidance/kinds'
import { draw, noPlainWordIsLeft, play, setTheStage, words } from '../../__tests__/scenes'
import { formatCurrency } from '../../core/api'
import { openLanguage } from '../../core/language'
import { clusterRecurringItems, compactDueWords } from '../billsRedesign/clusterRecurringItems'
import { orbitStats, paceLead } from '../budgetsRedesign/budgetsMath'
import { projectionLead } from '../goalsRedesign/goalsMath'
import { dynamicClassFilters } from '../portfolioRedesign/portfolioModel'
import type { Scene } from '../../__tests__/scenes'
import type { RecurringRecord } from '../billsRedesign/clusterRecurringItems'
import type { CategoryAllocation } from '../budgetsRedesign/budgetsMath'
import type { GoalNumbers } from '../goalsRedesign/goalsMath'
import type { EnrichedHolding } from '../portfolioRedesign/portfolioModel'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const money = (amount: number) => formatCurrency(amount, 'EUR')
/** One paragraph for each, read as the page reads it: again when the language changes. */
const scene = (name: string, says: () => readonly string[]): Scene => [
  name,
  {},
  () => draw(() => <For each={says()}>{(line) => <p>{line}</p>}</For>),
]

// ── Budgets ──────────────────────────────────────────────────────────

const spent = (category_id: number, amount: number, name = `CAT-${String(category_id)}`) =>
  ({ category_id, category_name: name, allocated: 100, spent: amount }) as CategoryAllocation
const pace = (rows: readonly CategoryAllocation[], more = {}) =>
  paceLead(rows, (row) => row.allocated, {
    hasAnyBudget: true,
    monthLabel: 'MONTH-A',
    money,
    ...more,
  })
const ring = (limit: number, sum: number) => {
  const { usedLabel, spentPhrase, topText, subText } = orbitStats(limit, sum, 100, money)
  return `${topText} | ${subText} | ${usedLabel} | ${spentPhrase}`
}
const BUDGETS = scene('Budgets', () => [
  pace([], { hasAnyBudget: false }),
  pace([spent(1, 10)]),
  pace([spent(1, 10)], { bills: null }),
  pace([spent(1, 130)]),
  pace([spent(1, 90)]),
  pace([spent(1, 90), spent(2, 10)]),
  pace([spent(1, 90), spent(2, 10), spent(3, 10)]),
  ring(0, 40),
  ring(400, 150),
  ring(150, 190),
  ring(200, -30),
  ring(10, 12_345),
])

// ── Goals ────────────────────────────────────────────────────────────

const goal = (name: string) =>
  ({ name, target_amount: 2000, current_amount: 500, monthly_contribution: 250 }) as GoalNumbers
const lead = (goals: readonly GoalNumbers[], monthly: number) =>
  projectionLead(goals, monthly, money, (ahead) => `MONTH+${String(ahead)}`)
const GOALS = scene('Goals', () => [
  lead([], 0),
  lead([goal('GOAL-A')], 0),
  lead([goal('GOAL-A')], 250),
  lead([goal('GOAL-A'), goal('GOAL-B'), goal('GOAL-C')], 750),
])

// ── Portfolio ────────────────────────────────────────────────────────

const PORTFOLIO = scene('Portfolio', () =>
  dynamicClassFilters(
    ['Crypto', 'ETFs', 'Bonds & gold', 'Equities'].map(
      (assetClass) => ({ assetClass }) as EnrichedHolding
    )
  ).map(({ label }) => label)
)

// ── Bills ────────────────────────────────────────────────────────────

const TODAY = '2026-12-10'
const item = (id: number, more: Partial<RecurringRecord> = {}): RecurringRecord => ({
  ...{ id, name: `BILL-${String(id)}`, amount: 100 - id, due_date: TODAY, next_due_date: TODAY },
  ...{ frequency: 'monthly', paid: false, autopay: false, profile_id: 1, ...more },
})
const filed = (items: readonly RecurringRecord[]) => clusterRecurringItems(items, TODAY).clusters
const FEW = [
  item(1, { category_name: 'CAT-1' }),
  item(2),
  item(3, { type: 'subscription' }),
  item(4, { name: 'Netflix', type: 'subscription' }),
]
const MANY = [1, 2, 3, 4, 5, 6].map((id) => item(id, { category_name: `CAT-${String(id)}` }))
const due = (next_due_date: string, more = {}) =>
  compactDueWords(item(1, { next_due_date, ...more }), TODAY)
const BILLS = scene('Bills', () => [
  ...filed(FEW).map(({ name }) => name),
  ...filed(MANY).map(({ name }) => name),
  due(TODAY, { is_active: 0 }),
  due('2026-12-28', { paid: true }),
  due('2027-12-10', { paid: true }),
  due('2026-12-09'),
  due(TODAY),
  due('2026-12-11'),
  due('2026-12-15'),
])

// ── Categories, and the mail to someone who never signed up ──────────

const KIND_NAMES = scene('the kinds of spending', () => KINDS.map((kind) => KIND_LABELS[kind]))
const MAIL = scene('not your sign-up', () => [
  notYourSignUp('BRAND-A'),
  notYourSignUp('BRAND-A', { sameBrowser: false, seconds: 60 }),
])

const SCENES = [BUDGETS, GOALS, PORTFOLIO, BILLS, KIND_NAMES, MAIL]
const names = (...marks: readonly string[]) =>
  marks.flatMap((mark) => [1, 2, 3, 4, 5, 6].map((id) => `${mark}-${String(id)}`))

setTheStage({ now: new Date(2026, 11, 10, 12) })
afterEach(() => openLanguage('en'))

describe('in English', () => {
  it.each(SCENES)('%s', async (name) => {
    await play(SCENES, name)
    expect(words()).toMatchSnapshot()
  })
})

it('keeps the id of each circle when the language changes, and one circle for what is named alike', async () => {
  const ids = (items: readonly RecurringRecord[]) => filed(items).map(({ id }) => id)
  const before = [ids(FEW), ids(MANY)]
  expect(before).toEqual([
    ['cat-1', 'regular-bills', 'other', 'streaming'],
    ['cat-1', 'cat-2', 'cat-3', 'cat-4', 'other'],
  ])
  await openLanguage('en-XA')
  expect([ids(FEW), ids(MANY)]).toEqual(before)
  const [mine] = filed([item(3, { type: 'subscription' })])
  expect(filed([item(1, { category_name: mine!.name }), ...FEW.slice(2, 3)])).toHaveLength(1)
})

it('folds the small circles into a category that is called Other, however it is written', () => {
  const own = [item(0, { category_name: 'OTHER' }), ...MANY]
  expect(filed(own).map(({ name, items }) => [name, items.length])).toEqual([
    ...[['OTHER', 4]],
    ...['CAT-1', 'CAT-2', 'CAT-3'].map((name) => [name, 1]),
  ])
})

noPlainWordIsLeft(SCENES, [
  ...['MONTH-A', 'GOAL-A', 'GOAL-B', 'GOAL-C', 'BRAND-A', 'MONTH+6', ...names('CAT', 'BILL')],
])
