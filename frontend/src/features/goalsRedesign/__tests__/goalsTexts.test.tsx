/**
 * The Goals page, in words: each sentence in English, and no plain word left in the test language. Its
 * figures and the sentence over the chart are held by goalsMath.test.ts, and its forms by their own tests.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  agree,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  stage,
  strike,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import GoalsRedesign from '../GoalsRedesign'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const goal = (id: number, over: object = {}) => ({
  ...{ id, name: `GOAL-${'ABCDEF'[id - 1]}`, target_amount: 6000, current_amount: 1500 },
  ...{ monthly_contribution: 0, target_date: null, category_id: null, profile_id: 1 },
  ...{ created_at: '2041-01-01', ...over },
})
const GOALS = [
  goal(1, { monthly_contribution: 250, target_date: '2042-12-03' }),
  goal(2),
  goal(3, { target_date: '2043-02-01' }),
  goal(4, { monthly_contribution: 100, category_id: 1 }),
  goal(5, { category_id: 9 }),
  goal(6, { current_amount: 6000, target_date: '2041-01-05' }),
]
const LIST = 'GET /api/savings-goals'
const DELETE = 'DELETE /api/savings-goals/1'

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  {
    [LIST]: GOALS,
    'GET /api/categories': [{ id: 1, name: 'CATEGORY-A', color: '#fff', type: 'expense' }],
    ...answers,
  },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine, { id: 2, name: 'PROFILE-B' }] as never)
    setCurrentProfile(mine as never)
    setPage('goals')
    await draw(() => <GoalsRedesign />)
    await then?.()
    await settle()
  },
]
const bin = () => press('goal-delete-btn')
/** A point of the chart, under the pointer. */
const point = async (at: number) => {
  stage().querySelectorAll('circle[tabindex]')[at]!.dispatchEvent(new FocusEvent('focus'))
  await settle()
}

const SCENES: readonly Scene[] = [
  page('the goals', {}),
  page('waiting', { [LIST]: 'waits' }),
  page('no goals', { [LIST]: [] }),
  page('not read', { [LIST]: 'breaks' }),
  page('one goal', { [LIST]: [goal(2)] }),
  page('all reached', {
    [LIST]: [goal(5, { current_amount: 6000 }), goal(6, { current_amount: 6000, category_id: 9 })],
  }),
  page('none that is reached', { [LIST]: [goal(2)] }, () => press('goals-filter-reached')),
  page('goals of two profiles', { [LIST]: [goal(1), goal(2, { profile_id: 2 })] }),
  page('a point with a pace', {}, () => point(1)),
  page('a point without one', { [LIST]: [goal(2)] }, () => point(1)),
  page('on a phone', {}, async () => {
    window.innerWidth = 390
    strike()
    await draw(() => <GoalsRedesign />)
  }),
  page('a goal to delete', {}, bin),
  ...(
    [
      ['a goal deleted', { ok: true }],
      ['a goal that was deleted already', 404],
      ['a goal not deleted', 'breaks'],
    ] as const
  ).map(([name, answer]) =>
    page(name, { [DELETE]: answer }, async () => {
      await bin()
      await agree()
    })
  ),
]

setTheStage({ now: NOW })
const WIDE = window.innerWidth
afterEach(() => {
  window.innerWidth = WIDE
})
const texts = async () => words(await said())

describe('in English', () => {
  it('the goals', async () => {
    await play(SCENES, 'the goals')
    expect(await texts()).toMatchSnapshot()
  })
  it.each(SCENES.slice(1).map(([name]) => name))('what is new with %s', async (name) => {
    await play(SCENES, 'the goals')
    const before = await texts()
    strike()
    await play(SCENES, name)
    const now = new Set(await texts())
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
  it('each card, read as one', async () => {
    await play(SCENES, 'the goals')
    expect(
      [
        ...stage().querySelectorAll(
          '[class*="goalAmounts"], [class*="goalMeta"], [class*="kpiCell"]'
        ),
      ].map((part) => part.textContent)
    ).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...['GOAL-A', 'GOAL-B', 'GOAL-C', 'GOAL-D', 'GOAL-E', 'GOAL-F', 'CATEGORY-A'],
  // PR: the two profiles' initials, on their badges.
  ...['PROFILE-A', 'PROFILE-B', 'PR'],
])
