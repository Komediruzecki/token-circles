/**
 * The Categories page, in words: each sentence in English, and no plain word left in the test language.
 * Its form and its Remembered tab have tests of their own.
 */
import { describe, expect, it, vi } from 'vitest'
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
import { setPeriod } from '../../../core/periodStore'
import CategoriesRedesign from '../CategoriesRedesign'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const category = (id: number, over: object = {}) => ({
  ...{ id, name: `CATEGORY-${'ABCDEFGH'[id - 1]}`, type: 'expense', color: '#fff', icon: null },
  ...{ profile_id: 1, parent_id: null, kind: null, essential: null, exclude_from_totals: 0 },
  ...{ holds_loans: 0, ...over },
})
const CATEGORIES = [
  category(1, { kind: 'housing', essential: 1 }),
  category(2, { kind: 'eating_out', essential: 0 }),
  category(3),
  category(4, { holds_loans: 1, exclude_from_totals: 1 }),
  category(5, { type: 'income' }),
  category(6, { type: 'transfer' }),
  category(7, { type: 'account' }),
  category(8, { type: 'an old one' }),
]
const LIST = 'GET /api/categories'
const BUDGETS = 'GET /api/budgets/zero-based?month=2041-03'
const DELETE = 'DELETE /api/categories/1'

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  {
    [LIST]: CATEGORIES,
    [BUDGETS]: {
      allocations: [
        { category_id: 1, amount: 1200, spent: 800 },
        { category_id: 2, amount: 50, spent: 60.4 },
        { category_id: 3, amount: 0, spent: 0.5 },
      ],
    },
    ...answers,
  },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine, { id: 2, name: 'PROFILE-B' }] as never)
    setCurrentProfile(mine as never)
    setPage('categories')
    setPeriod({ mode: 'month', year: 2041, month: 2 })
    await draw(() => <CategoriesRedesign />)
    await then?.()
    await settle()
  },
]
const lookFor = async (what: string) => {
  const field = stage().querySelector<HTMLInputElement>('[data-test-id="categories-search"]')!
  field.value = what
  field.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await settle()
}
const remove = async () => {
  await press('edit-category-btn')
  await press('category-more')
  await press('delete-category-btn')
  await agree()
}

const SCENES: readonly Scene[] = [
  page('the spending ones', {}),
  page('waiting', { [LIST]: 'waits' }),
  page('no categories', { [LIST]: [] }),
  page('not read', { [LIST]: 'breaks' }),
  page('the budgets not read', { [BUDGETS]: 'breaks' }),
  page('income', {}, () => press('tab-income')),
  page('all of them', {}, () => press('tab-all')),
  page('none that brings income', { [LIST]: [category(1)] }, () => press('tab-income')),
  page('none that is spent on', { [LIST]: [category(5, { type: 'income' })] }),
  page('none by that name', {}, () => lookFor('ZZZ')),
  page('categories of two profiles', { [LIST]: [category(1), category(2, { profile_id: 2 })] }),
  page('a category deleted', { [DELETE]: { ok: true } }, remove),
  page('a category that was deleted already', { [DELETE]: 404 }, remove),
  page('a category not deleted', { [DELETE]: 'breaks' }, remove),
]

setTheStage({ now: NOW })
const texts = async () => words(await said())

describe('in English', () => {
  it('the spending ones', async () => {
    await play(SCENES, 'the spending ones')
    expect(await texts()).toMatchSnapshot()
  })
  it.each(SCENES.slice(1).map(([name]) => name))('what is new with %s', async (name) => {
    await play(SCENES, 'the spending ones')
    const before = await texts()
    strike()
    await play(SCENES, name)
    const now = new Set(await texts())
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
  it('each figure and each row, read as one', async () => {
    await play(SCENES, 'all of them')
    expect(
      [
        ...stage().querySelectorAll(
          '[class*="kpiCell"], [class*="catRowMeta"], [class*="budgetSlot"], [role="tab"]'
        ),
      ].map((part) => part.textContent)
    ).toMatchSnapshot()
  })
})

// The word on a row finds it, in either of its two places.
it.each([
  ['income', 1],
  ['housing', 1],
  ['CATEGORY-B', 1],
])('finds "%s"', async (what, many) => {
  await play(SCENES, 'all of them')
  await lookFor(what)
  expect(stage().querySelectorAll('[data-test-id="category-card"]')).toHaveLength(many)
})

noPlainWordIsLeft(SCENES, [
  ...'ABCDEFGH'.split('').map((letter) => `CATEGORY-${letter}`),
  // PR: the two profiles' initials, on their badges.
  ...['PROFILE-A', 'PROFILE-B', 'PR'],
  // What was typed in the search, at the end of a sentence.
  '"ZZZ".',
  // A type nobody knows any more, as it was stored.
  'An old one',
])
