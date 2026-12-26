/**
 * The Tags page, in words: each sentence in English, and no plain word left in the test language. What
 * its buttons do is held by tagsPage.test.tsx, and what a rule matches by the tests of shared/tagRules.ts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  agree,
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  said,
  setTheStage,
  settle,
  strike,
  type,
  words,
} from '../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { setPeriod } from '../../core/periodStore'
import Tags from '../Tags'
import type { Answer } from '../../__tests__/fakeServer'
import type { Scene } from '../../__tests__/scenes'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2041, 2, 9, 12)
const tag = (id: number, over: object = {}) => ({
  ...{ id, name: `TAG-${'ABC'[id - 1]}`, color: '#70b0f1', profile_id: 1 },
  ...{ income: 1200, expense: 300.5, transfer: 0, net: 899.5, count: 4, rule_count: 0 },
  ...over,
})
const rule = (id: number, over: object = {}) => ({
  ...{ id, tag_id: 1, name: 'RULE-A', auto_apply: true },
  criteria: { match: 'all', description: 'WORD-A', descriptionMode: 'contains' },
  ...over,
})
const month = (at: string, over: object = {}) => ({
  ...{ month: at, income: 0, expense: 0, transfer: 0, count: 1 },
  ...over,
})
const TAGS = [
  tag(1, { rule_count: 1 }),
  tag(2, { rule_count: 2, income: 0, expense: 0, net: 0, count: 0 }),
  tag(3, { net: -20, count: 1 }),
]
const DETAIL = {
  tag: tag(1),
  totals: {},
  monthly: [month('2040-12', { income: 1200 }), month('2041-02', { expense: 300.5 })],
  categories: [
    { category_id: 1, name: 'CATEGORY-A', color: '#70b0f1', type: 'income', total: 1200, count: 1 },
    { category_id: 2, name: 'CATEGORY-B', color: '#fff', type: 'expense', total: 300.5, count: 3 },
    { category_id: 3, name: 'CATEGORY-C', color: '#fff', type: 'transfer', total: 10, count: 2 },
    { category_id: 4, name: 'CATEGORY-D', color: '#fff', type: 'deduction', total: 5, count: 1 },
  ],
}
const MONTH = '?startDate=2041-03-01&endDate=2041-03-31'
const LIST = `GET /api/tags/summary${MONTH}`
const RULES = 'GET /api/tags/rules'
const OPEN = `GET /api/tags/1/summary${MONTH}`
const PREVIEW = 'POST /api/tags/rules/preview'
const APPLY = 'POST /api/tags/1/apply'

const page = (
  name: string,
  answers: Readonly<Record<string, Answer>>,
  then?: () => Promise<unknown>
): Scene => [
  name,
  {
    [LIST]: TAGS,
    [RULES]: [rule(1), rule(2, { name: '', auto_apply: false })],
    [OPEN]: DETAIL,
    'GET /api/categories': [
      {
        ...{ id: 1, name: 'CATEGORY-A', type: 'income', color: '#70b0f1', icon: '', profile_id: 1 },
        ...{ parent_id: null, tax_deductible: 0, created_at: '2041-01-01' },
      },
    ],
    'GET /api/accounts': [
      { id: 1, name: 'ACCOUNT-A', type: 'checking', currency: 'EUR', balance: 0, profile_id: 1 },
    ],
    ...answers,
  },
  async () => {
    const mine = { id: 1, name: 'PROFILE-A' }
    setProfiles([mine] as never)
    setCurrentProfile(mine as never)
    setPage('tags')
    setPeriod({ mode: 'month', year: 2041, month: 2 })
    await draw(() => <Tags />)
    await then?.()
    await settle()
  },
]

const card = (id: number, at: number) => click(`[data-test-id="tag-card-${id}"] button`, at)
const open = () => card(1, 0)
/** A rule of the open tag: its Edit is 0, its Delete 1. */
const ruleButton = (at: number) => click('li button', at)
/** Beside the rules: + Add rule, and to apply them all. */
const forRules = (at: number) => click('[class*="ruleActions"] button', at)
const write = async () => {
  await open()
  await forRules(0)
  await type('[data-test-id="tag-rule-editor"] [placeholder]:nth-of-type(1)', 'RULE-B')
}
/** In the editor: preview, apply, save, cancel. */
const inEditor = (at: number) => click('[class*="editorActions"] button', at)
const written = async () => {
  await write()
  const [, description] =
    byId('tag-rule-editor').querySelectorAll<HTMLInputElement>('input[type="text"]')
  description.value = 'WORD-B'
  description.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}
const found = (over: object = {}) => ({
  ...{ matched: 5, already_tagged: 3, new_matches: 2, scanned: 40, truncated: false },
  sample: [{ id: 1, description: 'WORD-C', amount: 12.5, date: '2041-02-03', type: 'expense' }],
  ...over,
})
const applied = (over: object = {}) => ({
  ...{ matched: 5, tagged: 2, scanned: 40, truncated: false },
  ...over,
})
const flow = (...monthly: object[]) => ({ [OPEN]: { ...DETAIL, monthly } })

/** Each group begins with the page the others in it start from. */
const THE_TAGS: readonly Scene[] = [
  page('the tags', {}),
  page('waiting', { [LIST]: 'waits' }),
  page('no tags', { [LIST]: [] }),
  page('one tag', { [LIST]: [tag(1, { rule_count: 0 })], [RULES]: [] }),
  page('not read', { [LIST]: 'breaks' }),
  page('a tag to delete', {}, () => card(1, 5)),
  ...(
    [
      ['a tag deleted', { ok: true }],
      ['a tag that was deleted already', 404],
      ['a tag not deleted', 'breaks'],
    ] as const
  ).map(([name, answer]) =>
    page(name, { 'DELETE /api/tags/1': answer }, async () => {
      await card(1, 5)
      await agree()
    })
  ),
]
const A_TAG: readonly Scene[] = [
  page('a tag open', {}, open),
  page('a tag with money one way in', flow(month('2041-02', { income: 5 })), open),
  page('a tag with money one way out', flow(month('2041-02', { expense: 5 })), open),
  page('a tag with transfers only', flow(month('2041-02', { transfer: 5 })), open),
  page(
    'a tag with nothing in the period',
    { [OPEN]: { ...DETAIL, monthly: [], categories: [] } },
    open
  ),
  page('a tag not read', { [OPEN]: 'breaks' }, open),
  page('a tag without a rule', { [RULES]: [] }, open),
  page('a tag with one rule', { [RULES]: [rule(1)] }, open),
  page('the rules not read', { [RULES]: 'breaks' }, open),
  page('a rule to delete', {}, async () => {
    await open()
    await ruleButton(1)
  }),
  page('a rule deleted', { 'DELETE /api/tags/rules/1': { ok: true } }, async () => {
    await open()
    await ruleButton(1)
    await agree()
  }),
  page('a rule not deleted', { 'DELETE /api/tags/rules/1': 'breaks' }, async () => {
    await open()
    await ruleButton(1)
    await agree()
  }),
  ...(
    [
      ['applied', applied()],
      ['applied to one', applied({ matched: 1, tagged: 1 })],
      ['applied, nothing new', applied({ tagged: 0 })],
      ['applied to the newest only', applied({ truncated: true })],
      ['being applied', 'waits'],
      ['not applied', 'breaks'],
    ] as const
  ).map(([name, answer]) =>
    page(name, { [APPLY]: answer }, async () => {
      await open()
      await forRules(1)
    })
  ),
]
const A_RULE: readonly Scene[] = [
  page('a new rule', {}, write),
  page('a rule being changed', {}, async () => {
    await open()
    await ruleButton(0)
  }),
  page('a rule changed', { 'PUT /api/tags/rules/1': { ok: true } }, async () => {
    await open()
    await ruleButton(0)
    await inEditor(2)
  }),
  page('a new rule without a condition, saved', {}, async () => {
    await write()
    await inEditor(2)
  }),
  page('a new rule without a condition, applied', {}, async () => {
    await write()
    await inEditor(1)
  }),
  page('a new rule saved', { 'POST /api/tags/rules': rule(3) }, async () => {
    await written()
    await inEditor(2)
  }),
  page('a new rule not saved', { 'POST /api/tags/rules': 'breaks' }, async () => {
    await written()
    await inEditor(2)
  }),
  ...(
    [
      ['a preview', found()],
      ['a preview of one', found({ matched: 1, new_matches: 1, sample: [] })],
      ['a preview of the newest only', found({ truncated: true, scanned: 20_000 })],
      [
        'a preview that finds nothing',
        found({
          ...{ matched: 0, new_matches: 0, sample: [] },
          conditions: [
            { key: 'description', label: 'LABEL-A', matched: 3 },
            { key: 'types', label: 'LABEL-B', matched: 0 },
          ],
        }),
      ],
      ['a preview on its way', 'waits'],
      ['no preview', 'breaks'],
    ] as const
  ).map(([name, answer]) =>
    page(name, { [PREVIEW]: answer }, async () => {
      await written()
      await inEditor(0)
    })
  ),
  page('a new rule being applied', { [APPLY]: 'waits' }, async () => {
    await written()
    await inEditor(1)
  }),
]

const SCENES = [...THE_TAGS, ...A_TAG, ...A_RULE]

setTheStage({ now: NOW })

/** What a page says, and what each list to pick from offers. */
const texts = async () => words(await said())

describe('in English', () => {
  it('the tags', async () => {
    await play(SCENES, 'the tags')
    expect(await texts()).toMatchSnapshot()
  })
  it.each([
    ['a tag open', 'the tags'],
    ['a new rule', 'a tag open'],
    ...[THE_TAGS, A_TAG, A_RULE].flatMap(([[from], ...others]) =>
      others.map(([name]) => [name, from])
    ),
  ])('what %s says that %s does not', async (name, from) => {
    await play(SCENES, from)
    const before = await texts()
    strike()
    await play(SCENES, name)
    const now = new Set(await texts())
    expect([...now].filter((text) => !before.includes(text))).toMatchSnapshot()
  })
  it('a rule in words follows what is chosen', async () => {
    await play(SCENES, 'a new rule')
    const [match, description, counterparty] = byId('tag-rule-editor').querySelectorAll('select')
    expect([match, description, counterparty].map((list) => words(list))).toMatchSnapshot()
    await click('[data-test-id="tag-rule-editor"] [class*="chip"]', 1)
    expect(one('[class*="ruleSummary"]').textContent).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [
  ...['TAG-A', 'TAG-B', 'TAG-C', 'RULE-A', 'RULE-B', 'WORD-A', 'WORD-B', 'WORD-C', 'LABEL-A'],
  ...['LABEL-B', 'CATEGORY-A', 'CATEGORY-B', 'CATEGORY-C', 'CATEGORY-D', 'ACCOUNT-A', 'PROFILE-A'],
])
