/**
 * Counterparties in words: the page in its three views, the figure of who paid what, the list and the
 * panel of one of them. Each sentence in English, and no plain word left in the test language. What the
 * page works out is held by counterpartyData.test.ts and CounterpartiesRedesign.test.tsx. Invented names
 * and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { Refusal } from '../../../__tests__/fakeServer'
import {
  choose,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type as typeIn,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { resetTabProfileForTests } from '../../../core/apiProfileScope'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { toasts } from '../../../core/toastStore'
import CounterpartiesRedesign from '../CounterpartiesRedesign'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

type Line = readonly [day: string, who: string, amount: number, category?: number, role?: string]
type Given = {
  /** Money in is above zero. */
  lines?: readonly Line[] | Answer
  /** What all time holds, where it is more than the ninety days do. */
  older?: readonly Line[]
  moved?: Readonly<Record<string, string>>
  known?: readonly string[]
  readOnly?: boolean
  phone?: boolean
  settings?: Answer
  saved?: Answer
}

const category = (id: number, type: string, kind: string | null) => ({
  ...{ id, name: `CAT-${id}`, type, kind, color: '#888888', parent_id: null },
  ...{ icon: '', tax_deductible: false, essential: null, created_at: '', profile_id: 1 },
})
const CATEGORIES = [
  category(1, 'income', null),
  category(2, 'expense', 'housing'),
  category(3, 'expense', 'groceries'),
  category(4, 'expense', 'gifts'),
]
/** One of each: a person two ways, a payor, a landlord, a shop and a small one. */
const LINES: readonly Line[] = [
  ['2026-12-10', 'WHO-A', 140, 1],
  ['2026-12-02', 'WHO-A', -60, 3],
  ['2026-12-01', 'WHO-B', 2400, 1],
  ['2026-11-30', 'WHO-C', -900, 2],
  ['2026-11-02', 'WHO-C', -900, 2],
  ['2026-12-05', 'SHOP-A', -80, 3],
  ['2026-12-06', 'SHOP-A', -45, 3],
  ['2026-12-07', 'SHOP-B', -9, 3],
]
const entries = (lines: readonly Line[]) =>
  lines.map(([date, who, amount, category_id = null, transfer_role = null], at) => ({
    ...{
      id: at + 1,
      date,
      amount,
      category_id,
      transfer_role,
      type: amount > 0 ? 'income' : 'expense',
    },
    ...{
      description: `ENTRY-${at}`,
      account_id: 1,
      currency: 'EUR',
      exchange_rate: 1,
      profile_id: 1,
    },
    ...{ amount_local: null, notes: '', created_at: '', updated_at: '' },
    ...(amount > 0 ? { payor: who, beneficiary: '' } : { payor: '', beneficiary: who }),
  }))

const RANGES = ['2026-11-13', '2026-09-14', '2026-01-01'].map(
  (from) => `?startDate=${from}&endDate=2026-12-13`
)
const answersOf = (given: Given): Record<string, Answer> => {
  const lines = given.lines ?? LINES
  const body = Array.isArray(lines) ? entries(lines as readonly Line[]) : (lines as Answer)
  return {
    ...Object.fromEntries(RANGES.map((range) => [`GET /api/transactions${range}`, body])),
    'GET /api/transactions': given.older ? entries(given.older) : body,
    'GET /api/categories': CATEGORIES,
    'GET /api/accounts': [
      { id: 1, name: 'ACCOUNT-A', type: 'giro', currency: 'EUR', balance: 0, profile_id: 1 },
    ],
    'GET /api/settings': given.settings ?? {
      counterparty_overrides_1: JSON.stringify(given.moved ?? {}),
    },
    'GET /api/people': { people: (given.known ?? []).map((name, at) => ({ id: at + 1, name })) },
    'PUT /api/settings': given.saved ?? {},
  }
}

const page = (name: string, given: Given = {}, then?: () => Promise<unknown>): Scene => [
  name,
  answersOf(given),
  async () => {
    // A scene starts as a page that is opened anew: the tab, the period and the sort of the one before go.
    resetTabProfileForTests()
    __resetDataVersionsForTest()
    if (given.phone) {
      vi.stubGlobal('matchMedia', (media: string) => ({
        ...{ media, matches: media.includes('768px') },
        ...{ addEventListener() {}, removeEventListener() {} },
      }))
    }
    const profile = {
      ...{ id: 1, name: 'PROFILE-A' },
      ...(given.readOnly ? { is_owner: false, visibility: 'household_view' } : {}),
    }
    setProfiles([profile] as never)
    setCurrentProfile(profile as never)
    localStorage.setItem('selectedProfileIds', '[1]')
    setPage('counterparties')
    await draw(() => <CounterpartiesRedesign />)
    await settle()
    await settle()
    await then?.()
    await settle()
  },
]
const search = (text: string) => typeIn('[data-test-id="cp-search-input"]', text)
const period = (id: string) => choose('[data-test-id="cp-period-select"]', id)
const small = (count: number): Line[] =>
  Array.from({ length: count }, (_, at) => ['2026-12-07', `SMALL-${at}`, -9 - at, 3] as const)

const PAGE: readonly Scene[] = [
  page('one of each'),
  page('one of each, over thirty days', {}, () => period('30d')),
  page('one of each, this year', {}, () => period('ytd')),
  page('one of each, over all time', {}, () => period('all')),
  page('several of each', {
    lines: [
      ...LINES,
      ['2026-12-03', 'WHO-D', 20, 1],
      ['2026-12-04', 'WHO-D', -30, 3],
      ['2026-12-04', 'WHO-E', 300, 1],
    ],
    known: ['WHO-A'],
    moved: { 'WHO-E': 'people' },
  }),
  page('a payor alone', { lines: [['2026-12-01', 'WHO-B', 2400, 1]] }),
  page('a shop alone', { lines: [['2026-12-05', 'SHOP-A', -80, 3]] }),
  page('paid back in full', {
    lines: [
      ['2026-12-01', 'WHO-A', 50, 1],
      ['2026-12-02', 'WHO-A', -50],
    ],
  }),
  page('more than the figure holds', { lines: [...LINES, ...small(3)] }, () =>
    press('cp-tab-shops')
  ),
  page('more than the figure holds on a phone', {
    phone: true,
    lines: Array.from({ length: 7 }, (_, at) => ['2026-12-01', `WHO-${at}`, 100 + at, 1] as const),
  }),
  page('someone in the figure is pointed at', {}, async () => {
    one('[data-test-id="meridian-row"]').dispatchEvent(new MouseEvent('mouseenter'))
  }),
  page(
    'someone in the figure with one entry is pointed at',
    { lines: [['2026-12-01', 'WHO-B', 2400, 1]] },
    async () => {
      one('[data-test-id="meridian-row"]').dispatchEvent(new MouseEvent('mouseenter'))
    }
  ),
  page('people and organizations', {}, () => press('cp-tab-key')),
  page('the shops', {}, () => press('cp-tab-shops')),
  page('the shops, small ones too', {}, async () => {
    await press('cp-tab-shops')
    await press('cp-hide-small-toggle')
  }),
  page('two small shops', { lines: [...LINES, ...small(1)] }, () => press('cp-tab-shops')),
  page('small shops alone', { lines: small(2) }, () => press('cp-tab-shops')),
  page('a search that finds a shop', {}, () => search('shop')),
  page('a search that finds nobody', {}, () => search('nobody')),
  page('the search of a phone', {}, () => press('cp-mobile-search-toggle')),
  page('one hidden', { moved: { 'SHOP-A': 'hidden' } }),
  page('two hidden, and shown', { moved: { 'SHOP-A': 'hidden', 'WHO-B': 'hidden' } }, () =>
    press('cp-toggle-hidden-btn')
  ),
  page('nobody in ninety days, and someone before', {
    lines: [],
    older: [['2025-03-01', 'WHO-B', 500, 1]],
  }),
  page('nobody at all', { lines: [] }),
  page('nobody at all, over all time', { lines: [] }, () => period('all')),
  page('not here yet', { lines: 'waits' }),
  page('no connection', { lines: 'offline' }),
  page('an error nobody foresaw', { lines: 'breaks' }),
  page('refused', { lines: new Refusal(503, {}) }),
]

const open = (name: string, given: Given, at = 0, then?: () => Promise<unknown>) =>
  page(name, given, async () => {
    await press('cp-row-name', at)
    await then?.()
  })
const only = (...lines: Line[]): Given => ({ lines })
const PANELS: readonly Scene[] = [
  open('money both ways', { known: ['WHO-A'] }),
  open('money both ways, over thirty days', {}, 0, () => period('30d')),
  open('money both ways, this year', {}, 0, () => period('ytd')),
  open('money both ways, over all time', {}, 0, () => period('all')),
  open('a payor', only(['2026-12-01', 'WHO-B', 2400, 1])),
  open('a landlord', only(['2026-11-30', 'WHO-C', -900, 2])),
  open('borrowed', only(['2026-12-01', 'WHO-F', 200, 1, 'borrowed'])),
  open('a gift', only(['2026-12-01', 'WHO-G', -40, 4])),
  page('a shop', {}, async () => {
    await press('cp-tab-shops')
    await press('cp-row-name')
  }),
  open('an entry without a category', only(['2026-12-01', 'WHO-H', 40])),
  open('moved by the person', {
    ...only(['2026-12-01', 'WHO-B', 2400, 1]),
    moved: { 'WHO-B': 'people' },
  }),
  open('in a profile that is only looked at', { readOnly: true }),
  page(
    'hidden, in a profile that is only looked at',
    { readOnly: true, moved: { 'SHOP-A': 'hidden' } },
    async () => {
      await press('cp-toggle-hidden-btn')
      const rows = document.querySelectorAll('[data-test-id="cp-row-name"]')
      await press('cp-row-name', rows.length - 1)
    }
  ),
]

/** A visitor's own words, and the K of a short amount, which the language's own numbers write. */
const THEIRS = [
  ...['4K', '8K'],
  ...['PROFILE-A', 'ACCOUNT-A', 'nobody'],
  ...['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 0, 1, 2, 3, 4, 5, 6].map((at) => `WHO-${at}`),
  ...['SHOP-A', 'SHOP-B', 'SMALL-0', 'SMALL-1', 'SMALL-2'],
  ...[1, 2, 3, 4].map((id) => `CAT-${id}`),
  ...Array.from({ length: 12 }, (_, at) => `ENTRY-${at}`),
]

setTheStage({ now: new Date(2026, 11, 13, 12) })

describe('in English', () => {
  it('the page, as it opens', async () => {
    await play(PAGE, PAGE[0]![0])
    expect(words(stage())).toMatchSnapshot()
  })
  it('what the page says in its other states', async () => {
    expect(await whatElseIsSaid(PAGE)).toMatchSnapshot()
  })
  it.each(PANELS.map(([name]) => name))('the panel: %s', async (name) => {
    await play(PANELS, name)
    expect(words(one('[role="dialog"]'))).toMatchSnapshot()
  })
  it('says that a group was not kept', async () => {
    await play([open('refused', { saved: 503 }, 0, () => press('cp-group-opt-shops'))], 'refused')
    expect(toasts().map(({ message }) => message)).toEqual(["Couldn't save counterparty group."])
  })
})

noPlainWordIsLeft([...PAGE, ...PANELS], THEIRS)
