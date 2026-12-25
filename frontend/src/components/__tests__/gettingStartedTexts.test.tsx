/**
 * Getting started's card with each of its steps (shared/orientation.ts), drawn in the test language: no
 * plain word is left, also when the language changes while the steps are on the screen. What each step
 * says in English is held by core/__tests__/orientation.test.ts.
 */
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { byId, draw, noPlainWordIsLeft, one, play, setTheStage } from '../../__tests__/scenes'
import { setPage } from '../../core/appStore'
import type { OrientationFacts } from '../../../../shared/orientation'
import type { Scene } from '../../__tests__/scenes'

const held = vi.hoisted(() => ({
  facts: null as unknown,
  /** One object until the facts change, as in the app: a change of the language makes no new steps. */
  snapshot: {},
}))

vi.mock('../../core/gettingStarted', () => ({
  gettingStartedRecord: () => ({ hidden: false }),
  loadGettingStarted: () => Promise.resolve(),
  hideGettingStarted: () => {},
}))
vi.mock('../../core/achievementsStore', () => ({ snapshot: () => held.snapshot }))
vi.mock('../../core/orientationOnce', () => ({ orientationFactsOnce: () => held.facts }))
vi.mock('../../core/afterPaint', () => ({
  afterPaint: (work: () => void) => {
    work()
  },
}))
// The articles' names, which have not moved.
vi.mock('../guidance/ArticleLink', () => ({ default: () => null }))

/** Facts no rule applies to. */
const SETTLED: OrientationFacts = {
  today: '2026-11-19',
  trackedMonthsInYear: 12,
  subscriptionsSpotted: 0,
  billsSpotted: 0,
  entries: 100,
  uncategorised: 0,
  topUnbudgeted: null,
  heavyMonth: null,
  loans: 0,
  cushionMonths: 2,
  cushionAgainst: 'needs',
}
const step = (name: string, facts: Partial<OrientationFacts>): Scene => [
  name,
  {},
  async () => {
    held.facts = { ...SETTLED, ...facts }
    held.snapshot = {}
    const { GettingStartedCard } = await import('../GettingStarted')
    await draw(() => <GettingStartedCard />)
  },
]

const SCENES: readonly Scene[] = [
  ...[0, 1, 4].map((n) => step(`${n} months tracked`, { trackedMonthsInYear: n })),
  ...[1, 2].flatMap((n) => [
    step(`${n} subscriptions found`, { subscriptionsSpotted: n }),
    step(`${n} regular payments found`, { subscriptionsSpotted: n, billsSpotted: 1 }),
    step(`${n} loans`, { loans: n }),
  ]),
  step('one entry of five without a category', { entries: 5, uncategorised: 1 }),
  step('40 entries without a category', { uncategorised: 40 }),
  step('a category without a budget', { topUnbudgeted: { categoryId: 7, name: 'Groceries' } }),
  step('a category without a budget, but for another', {
    topUnbudgeted: { categoryId: 7, name: 'Groceries', notCounting: 'Rent' },
  }),
  step('a month in the red', { heavyMonth: '2026-09' }),
  ...(['needs', 'spending'] as const).flatMap((cushionAgainst) =>
    [0, 1, 12].map((days) =>
      step(`${days} days of ${cushionAgainst}`, {
        cushionMonths: days / 30 + 0.001,
        cushionAgainst,
      })
    )
  ),
]

beforeAll(() => import('../GettingStarted'), 120_000)
setTheStage({ now: new Date('2026-11-19T12:00:00Z') })
beforeEach(() => {
  setPage('dashboard')
})

it('has its name and a way to put it away', async () => {
  await play(SCENES, 'a month in the red')
  expect(one('#getting-started-title').textContent).toBe('Getting started')
  expect(byId('getting-started-hide').textContent).toBe('Hide')
})

noPlainWordIsLeft(SCENES, ['Groceries', 'Rent'])
