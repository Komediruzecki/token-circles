/**
 * The Housing page, in words: each sentence in English, and no plain word left in the test language. Its
 * form is held by housingForm.test.tsx, and what a month of subscriptions costs by housingSubscriptions.test.tsx.
 */
import { describe, expect, it, vi } from 'vitest'
import { serverNowSays } from '../../__tests__/fakeServer'
import {
  agree,
  draw,
  noPlainWordIsLeft,
  play,
  pressButton,
  said,
  setTheStage,
  settle,
  strike,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import Housing from '../Housing'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const cost = (id: number, over: object) => ({
  ...{ id, type: 'rent', name: 'COST-A', monthly_amount: 700, due_date: '12-01', autopay: 1 },
  ...{ notes: '', profile_id: 1, ...over },
})
const COSTS = [
  cost(1, { notes: 'NOTE-A' }),
  cost(2, {
    type: 'property_tax',
    name: 'COST-B',
    monthly_amount: '55.5',
    autopay: 0,
    due_date: '',
  }),
  cost(3, { type: 'sauna', name: '' }),
]
const plan = (id: number, over: object) => ({
  ...{ id, name: 'PLAN-A', amount: 120, due_date: '2041-03-14', frequency: 'yearly', is_active: 1 },
  ...over,
})
const LIST = 'GET /api/housing'
const PLANS = 'GET /api/bills?type=subscription'
const DELETE = 'DELETE /api/housing/1'

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  { [LIST]: { housings: COSTS }, [PLANS]: [], ...answers },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine] as never)
    setCurrentProfile(mine as never)
    setPage('housing')
    await draw(() => <Housing />)
    await then?.()
    await settle()
  },
]
const bin = () => pressButton('[data-test-id="housing-card-delete"]')

const SCENES: readonly Scene[] = [
  page('the costs', {}),
  page('waiting', { [LIST]: 'waits' }),
  page('no costs', { [LIST]: { housings: [] } }),
  page('not read', { [LIST]: 'breaks' }),
  page('with subscriptions', {
    [PLANS]: [plan(1, {}), plan(2, { name: 'PLAN-B', frequency: 'monthly', due_date: '' })],
  }),
  page('a cost to delete', {}, bin),
  ...(
    [
      ['a cost deleted', { ok: true }],
      ['a cost not deleted', 'breaks'],
    ] as const
  ).map(([name, answer]) =>
    page(name, { [DELETE]: answer }, async () => {
      await bin()
      await agree()
    })
  ),
  page('a cost that was deleted already', { [DELETE]: 404 }, async () => {
    await bin()
    serverNowSays({ [LIST]: { housings: COSTS.slice(1) } })
    await agree()
  }),
]

setTheStage({ now: NOW })
const texts = async () => words(await said())

describe('in English', () => {
  it('the costs', async () => {
    await play(SCENES, 'the costs')
    expect(await texts()).toMatchSnapshot()
  })
  it.each(SCENES.slice(1).map(([name]) => name))('what is new with %s', async (name) => {
    await play(SCENES, 'the costs')
    const before = await texts()
    strike()
    await play(SCENES, name)
    const now = new Set(await texts())
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [...['COST-A', 'COST-B', 'NOTE-A', 'PLAN-A', 'PLAN-B', 'PROFILE-A']])
