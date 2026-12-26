/**
 * The Remembered tab, in words: each sentence in English, and no plain word left in the test
 * language. What a change sends and which rows it moves is held by the Worker's tests and by
 * tests/remembered.spec.ts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  choose,
  draw,
  holdTime,
  later,
  noPlainWordIsLeft,
  play,
  press,
  said,
  setTheStage,
  settle,
  strike,
  type,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { toasts } from '../../../core/toastStore'
import Remembered, { lineDetail } from '../Remembered'
import type { RememberedEntry, WordPreview } from '../../../../../shared/filing/rememberedList'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const CATEGORIES = [
  { id: 1, name: 'CATEGORY-A', type: 'expense', icon: null, color: '#70b0f1', profile_id: 1 },
  { id: 2, name: 'CATEGORY-B', type: 'expense', icon: null, color: '#22c55e', profile_id: 1 },
  { id: 3, name: 'CATEGORY-C', type: 'income', icon: null, color: '#fff', profile_id: 1 },
]
const line = (over: Partial<RememberedEntry>): RememberedEntry =>
  ({
    ...{ id: 1, section: 'choices', match: 'payee', text: 'PAYEE-A', pattern: 'payee-a' },
    ...{ direction: 'expense', action: 'file', category_id: 1, category_name: 'CATEGORY-A' },
    ...{ rows: 0, last_date: null, categories: 1, stopped: null, profile_id: 1 },
    ...over,
  }) as RememberedEntry
const WORD = { match: 'word', text: 'WORD-A', pattern: 'word-a' } as const
const stop = (payee: string | null, category: string | null) => ({
  stopped: { at: '2041-02-03T10:00:00.000Z', payee, category_id: 2, category_name: category },
})
const LINES = [
  line({ ...WORD, id: 1, rows: 1, last_date: '2041-02-01' }),
  line({ id: 2, action: 'ask', category_id: null, category_name: null, rows: 5, categories: 3 }),
  line({
    ...WORD,
    id: 3,
    text: 'WORD-B',
    pattern: 'word-b',
    ...stop('PAYEE-B', 'CATEGORY-B'),
  } as never),
  line({ id: null, section: 'rules', ...WORD, text: 'WORD-C', pattern: 'word-c' }),
  line({
    id: null,
    section: 'rows',
    text: 'PAYEE-C',
    pattern: 'payee-c',
    rows: 12,
    last_date: '2041-02-07',
  }),
]
/** Forty-three payees read from the rows: three more than are shown at first. */
const MANY = Array.from({ length: 43 }, (_, at) =>
  line({
    id: null,
    section: 'rows',
    text: 'PAYEE-A',
    pattern: `payee-${at}`,
    rows: 2,
    last_date: '2041-02-07',
  })
)

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  { 'GET /api/remembered': LINES, ...answers },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine] as never)
    setCurrentProfile(mine as never)
    setPage('categories')
    await draw(() => <Remembered categories={CATEGORIES} />)
    await then?.()
    await settle()
  },
]

const seen = (over: Partial<WordPreview>): Answer => ({
  pattern: 'word-d',
  under: 0,
  without: 0,
  elsewhere: [],
  examples: [],
  taken: null,
  ...over,
})
const PREVIEW = 'POST /api/remembered/preview'
/** Add a word, with one typed and the preview in. */
const typed = async () => {
  holdTime()
  await press('remembered-add')
  await type('[data-test-id="remembered-word"]', 'WORD-D')
  await later(300)
}
const chosen = async () => {
  await typed()
  await choose('[data-test-id="remembered-word-category"]', '1')
  await later(300)
}
const FULL = seen({
  ...{
    under: 4,
    without: 2,
    elsewhere: [{ category_id: 9, category_name: 'CATEGORY-D', rows: 3 }],
  },
  examples: [{ payee: 'PAYEE-D', category_name: 'CATEGORY-D', date: '2041-02-05' }],
} as never)

const SCENES: readonly Scene[] = [
  page('the lines', {}),
  page('the lines, all unfolded', { 'GET /api/remembered': [...LINES, ...MANY] }, async () => {
    await press('remembered-rules-fold')
    await press('remembered-rows-fold')
  }),
  page('nothing yet', { 'GET /api/remembered': [] }),
  page('nothing that matches', { 'GET /api/remembered': [LINES[0]] }, () =>
    press('remembered-filter-ask')
  ),
  page('not read', { 'GET /api/remembered': 'breaks' }),
  page('a category picked', { 'PATCH /api/remembered/1': {} }, () =>
    choose('[data-test-id="remembered-line"] select', '2')
  ),
  page(
    'Ask me picked',
    { 'PATCH /api/remembered/4': {}, 'GET /api/remembered': [line({ id: 4 })] },
    () => choose('[data-test-id="remembered-line"] select', 'ask')
  ),
  page('a change not saved', { 'PATCH /api/remembered/1': 'breaks' }, () =>
    choose('[data-test-id="remembered-line"] select', '2')
  ),
  page('used again', { 'PATCH /api/remembered/3': {} }, () => press('remembered-use-again')),
  page('used again but for one', { 'PATCH /api/remembered/3': { kept: { text: 'PAYEE-B' } } }, () =>
    press('remembered-use-again')
  ),
  page('forgotten', { 'DELETE /api/remembered/1': {} }, () => press('remembered-remove')),
  page(
    'forgotten, and not brought back',
    { 'DELETE /api/remembered/1': {}, 'POST /api/remembered': 'breaks' },
    async () => {
      await press('remembered-remove')
      toasts()[0]!.action!.onClick()
    }
  ),
  page('Add a word', {}, () => press('remembered-add')),
  page('a word, seen', { [PREVIEW]: FULL }, typed),
  page('a word with its category, seen', { [PREVIEW]: FULL }, chosen),
  page(
    'a word that is there already',
    { [PREVIEW]: seen({ taken: { category_id: 1 } } as never) },
    chosen
  ),
  page(
    'a word that is there under another',
    { [PREVIEW]: seen({ taken: { category_id: 2 } } as never) },
    chosen
  ),
  page('a word not read', { [PREVIEW]: 'breaks' }, typed),
  page('a word not saved', { [PREVIEW]: FULL, 'POST /api/remembered': 'breaks' }, async () => {
    await chosen()
    await press('remembered-save')
  }),
  page('a word saved', { [PREVIEW]: FULL, 'POST /api/remembered': {} }, async () => {
    await chosen()
    await press('remembered-save')
  }),
]

setTheStage({ now: NOW })

describe('in English', () => {
  it('the lines', async () => {
    await play(SCENES, 'the lines')
    expect(words(await said())).toMatchSnapshot()
  })
  it.each(SCENES.slice(1).map(([name]) => name))('what is new with %s', async (name) => {
    await play(SCENES, 'the lines')
    const before = words(await said())
    strike()
    await play(SCENES, name)
    const now = new Set(words(await said()))
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
  it('what stands under a name', () => {
    const lines = [
      ...[{}, { rows: 1, last_date: '2041-02-01' }, { rows: 2, last_date: '2040-12-31' }],
      ...[1, 2].flatMap((rows) =>
        [1, 2, 5].map((categories) => ({ action: 'ask' as const, rows, categories }))
      ),
      ...[stop('PAYEE-B', 'CATEGORY-B'), stop(null, 'CATEGORY-B'), stop('PAYEE-B', null)],
      ...[stop(null, null), { stopped: { ...stop('PAYEE-B', null).stopped, at: 'no day' } }],
    ] as Partial<RememberedEntry>[]
    expect(
      lines.flatMap((over) =>
        (['expense', 'income'] as const).map((direction) =>
          lineDetail(line({ ...over, direction }))
        )
      )
    ).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...['CATEGORY-A', 'CATEGORY-B', 'CATEGORY-C', 'CATEGORY-D', 'PAYEE-A', 'PAYEE-B', 'PAYEE-C'],
  ...['PAYEE-D', 'WORD-A', 'WORD-B', 'WORD-C', 'WORD-D', 'word-d', 'PROFILE-A'],
])
