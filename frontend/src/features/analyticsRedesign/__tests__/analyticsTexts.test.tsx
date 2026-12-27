/**
 * Analytics in words: the page for a month, a year and a range, its three views, what a figure opens to
 * and a day of the heatmap. Each sentence in English, and no plain word left in the test language. What
 * it works out is held by analyticsMath.test.ts and features/__tests__/analytics*.test.tsx. Invented
 * names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  said,
  setTheStage,
  settle,
  stage,
  strike,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { chartWindow, toRange } from '../../../utils/period'
import { analyticsQuerySuffix, countedWindow, monthlyFetchWindow } from '../analyticsMath'
import AnalyticsRedesign from '../AnalyticsRedesign'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type { Period } from '../../../utils/period'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const NOW = new Date(2026, 11, 13, 12)
const TODAY = '2026-12-13'

const DECEMBER: Period = { mode: 'month', year: 2026, month: 11 }
const OCTOBER: Period = { mode: 'month', year: 2026, month: 9 }
const YEAR: Period = { mode: 'year', year: 2026 }
const range = (from: string, to: string): Period => ({
  ...{ mode: 'range', preset: 'custom', year: 2026, from, to },
})
const SPRING = range('2026-03-15', '2026-05-10')
/** Longer than the twelve months a chart draws. */
const LONG = range('2025-03-01', '2026-08-31')

type Group = { name: string; amount: number; uncategorised?: true }
type Given = {
  period?: Period
  /** `/api/stats/monthly`, and the same for the days before. */
  months?: readonly (readonly [month: string, income: number, expense: number])[] | Answer
  before?: readonly [income: number, expense: number]
  /** The categories, largest first, and what is left out of the totals. */
  spent?: readonly (readonly [name: string, amount: number])[] | Answer
  leftOut?: boolean
  flow?: { from?: readonly Group[]; to?: readonly Group[] } | Answer
  days?: Answer
  entries?: Answer
  view?: 'trends' | 'flow'
  tag?: boolean
  narrow?: boolean
  sharing?: 'household_summary'
  both?: boolean
}

const SCOPE = {
  ...{ includeExcluded: false, excludedIncome: 0, excludedExpense: 90, excludedCount: 2 },
  excludedCategories: [
    { id: 9, name: 'CAT-X', type: 'expense', income: 0, expense: 90, total: 90, count: 2 },
  ],
}
const sum = (groups: readonly Group[]) => groups.reduce((total, { amount }) => total + amount, 0)
const isList = (given: unknown): given is readonly (readonly [string, number, number])[] =>
  Array.isArray(given)

/** Every address the page reads, with the tag and with what is left out of the totals counted. */
const answersOf = (given: Given): Record<string, Answer> => {
  const period = given.period ?? DECEMBER
  const figures = toRange(period)
  const counted = countedWindow(figures, TODAY)
  const asked = monthlyFetchWindow(figures, chartWindow(period), TODAY)
  const months = given.months ?? [
    ['2026-11', 2100, 1500],
    ['2026-12', 2000, 1500],
  ]
  const spent = given.spent ?? [
    ['CAT-A', 1000],
    ['CAT-B', 400],
  ]
  const { from = [{ name: 'CAT-I', amount: 2000 }], to = [{ name: 'CAT-A', amount: 1500 }] } =
    typeof given.flow === 'object' ? (given.flow as { from?: Group[]; to?: Group[] }) : {}
  const scope = given.leftOut ? { dataScope: SCOPE } : {}
  const all: Record<string, Answer> = {
    'GET /api/tags': [{ id: 3, name: 'TAG-A' }],
    'GET /api/analytics/distinct-years': { years: [2024, 2025, 2026] },
    'GET /api/analytics/distinct-years?tagId=3': { years: [2026] },
  }
  // The days before, whichever they are: each comparison asks for its own.
  const befores = [
    ...['from=2026-11-01&to=2026-11-13', 'from=2026-09-01&to=2026-09-30'],
    ...['from=2025-01-01&to=2025-12-13', 'from=2026-01-17&to=2026-03-14'],
    ...['from=2023-09-01&to=2025-02-28', 'from=2023-08-31&to=2025-02-28'],
  ]
  for (const tag of [null, 3])
    for (const included of [false, true]) {
      const more = analyticsQuerySuffix(included, tag)
      if (given.before) {
        const [income, expense] = given.before
        for (const days of befores)
          all[`GET /api/stats/monthly?${days}${more}`] = [{ month: '2025-01', income, expense }]
      }
      all[`GET /api/stats/monthly?from=${asked.from}&to=${asked.to}${more}`] = isList(months)
        ? months.map(([month, income, expense]) => ({ month, income, expense }))
        : (months as Answer)
      const days = `from=${counted.from}&to=${counted.to}${more}`
      all[`GET /api/analytics/category-trends?type=expense&${days}`] = isList(spent)
        ? {
            labels: [],
            datasets: (spent as unknown as [string, number][]).map(([name, amount]) => ({
              ...{ category: name, category_name: name, data: [amount] },
            })),
            ...scope,
          }
        : (spent as Answer)
      all[`GET /api/analytics/cash-flow?${days}`] =
        typeof given.flow === 'string' || typeof given.flow === 'number'
          ? given.flow
          : { income: sum(from), expense: sum(to), incomeCategories: from, expenseCategories: to }
      for (const year of [2025, 2026])
        all[`GET /api/analytics/daily-heatmap?year=${year}&type=expense${more}`] = given.days ?? {
          ...{ dates: { [`${year}-02-14`]: 420 }, ...scope },
        }
      const tagged = tag === null ? '' : `&tag=${tag}`
      all[
        `GET /api/transactions?startDate=2026-02-14&endDate=2026-02-14&type=expense${tagged}&limit=25`
      ] = given.entries ?? []
    }
  return all
}

const page = (name: string, given: Given = {}, then?: () => Promise<unknown>): Scene => [
  name,
  answersOf(given),
  async () => {
    __resetDataVersionsForTest()
    if (given.narrow) {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        }
      )
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
        ...{ width: 340, height: 20, top: 0, left: 0, right: 340, bottom: 20, x: 0, y: 0 },
      } as DOMRect)
    }
    const sharing = given.sharing ? { is_owner: false, visibility: given.sharing } : {}
    const profiles = [
      { id: 1, name: 'PROFILE-A', ...sharing },
      { id: 2, name: 'PROFILE-B' },
    ].slice(0, given.both ? 2 : 1)
    localStorage.setItem('selectedProfileIds', given.both ? '[1,2]' : '[1]')
    setProfiles(profiles as never)
    setCurrentProfile(profiles[0] as never)
    setPeriod(given.period ?? DECEMBER)
    history.replaceState(null, '', `#analytics${given.tag ? '?tag=3' : ''}`)
    setPage('analytics')
    await draw(() => <AnalyticsRedesign />)
    await settle()
    await settle()
    if (given.view) await press(`analytics-tab-${given.view}`)
    await then?.()
    await settle()
  },
]

const NOTHING = { months: [], spent: [], flow: { from: [], to: [] }, days: { dates: {} } }
const whole = (year: number, income: number, expense: number) =>
  Array.from({ length: 12 }, (_, at) => {
    return [`${year}-${String(at + 1).padStart(2, '0')}`, income, expense] as const
  })
const YEAR_ROWS = whole(2026, 2000, 1800)
const named = (count: number, amount: (at: number) => number): Group[] =>
  Array.from({ length: count }, (_, at) => ({ name: `CAT-${at}`, amount: amount(at) }))

const OVERVIEW: readonly Scene[] = [
  page('a month that is running', { before: [2100, 1500] }),
  page('a month before, with more kept than in the one before it', {
    ...{ period: OCTOBER, months: [['2026-10', 2000, 1000]], before: [2000, 1500] },
  }),
  page('a year', { period: YEAR, months: YEAR_ROWS, before: [24_000, 20_000] }),
  page('two months and a half, with nothing before', {
    period: SPRING,
    months: [
      ['2026-03', 2000, 1000],
      ['2026-04', 2000, 1500],
      ['2026-05', 900, 1000],
    ],
  }),
  page('a range beside the one before it', {
    ...{ period: SPRING, months: [['2026-04', 2000, 1500]], before: [2000, 1000] },
  }),
  page('a range longer than its chart', {
    ...{ period: LONG, months: [...whole(2025, 2000, 1500), ...whole(2026, 2000, 1500)] },
  }),
  page('one category', { spent: [['CAT-A', 1500]] }),
  page('one category in a year', { period: YEAR, months: YEAR_ROWS, spent: [['CAT-A', 21_600]] }),
  page('income alone', { months: [['2026-12', 2000, 0]], spent: [], days: { dates: {} } }),
  page('nothing at all', NOTHING),
  page('nothing in a year', { ...NOTHING, period: YEAR }),
  page('picked by a tag', { tag: true }),
  page('two profiles, with a category left out', { both: true, leftOut: true }),
  page('nothing read', { months: 'offline', spent: 'offline', days: 'offline' }),
  page('the shares without a total', { months: 'offline' }),
  page('not here yet', { months: 'waits' }),
]
const TRENDS: readonly Scene[] = [
  page('the quarters of a year', { period: YEAR, months: YEAR_ROWS, view: 'trends' }),
  page('quarters in part', {
    ...{ period: range('2026-03-15', '2026-08-10'), view: 'trends' },
    months: [
      ['2026-03', 1000, 1200],
      ['2026-07', 1000, 400],
    ],
  }),
  page('the quarters not read', { view: 'trends', months: 'offline' }),
]
const FLOW: readonly Scene[] = [
  page('more came in', { view: 'flow' }),
  page('more went out', {
    ...{ view: 'flow', flow: { to: [{ name: 'CAT-A', amount: 2500.5 }] } },
  }),
  page('no income', { view: 'flow', flow: { from: [] } }),
  page('a year of no income', { view: 'flow', period: YEAR, flow: { from: [] } }),
  page('no cash flow', { view: 'flow', flow: { from: [], to: [] } }),
  page('small ones folded', {
    view: 'flow',
    flow: {
      from: named(9, (at) => 500 - at),
      to: [
        ...named(8, (at) => 400 - at),
        { name: 'Uncategorized', amount: 700, uncategorised: true },
      ],
    },
  }),
  page(
    'the small ones opened',
    {
      view: 'flow',
      flow: { from: named(9, (at) => 500 - at), to: named(9, (at) => 400 - at) },
    },
    async () => {
      for (const side of ['left', 'right']) {
        byId(`analytics-flow-node-${side}-more`).dispatchEvent(
          new MouseEvent('click', { bubbles: true })
        )
        await settle()
      }
    }
  ),
  page('on a phone', { view: 'flow', narrow: true, flow: { from: named(9, (at) => 500 - at) } }),
  page(
    'on a phone, the small ones opened',
    { view: 'flow', narrow: true, flow: { from: named(9, (at) => 500 - at) } },
    () => press('analytics-flow-row-left-more')
  ),
  page('the cash flow not here yet', { view: 'flow', flow: 'waits' }),
  page('the cash flow not read', { view: 'flow', flow: 'offline', days: 'offline' }),
]
/** What a figure opens to. It stays open while the language changes. */
const opens = (name: string, given: Given, id: string) => page(name, given, () => press(id))
const node = (name: string, given: Given, id: string) =>
  page(name, { view: 'flow', ...given }, async () => {
    byId(`analytics-flow-node-${id}`).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
  })
const NO_CATEGORY: Group[] = [
  { name: 'CAT-A', amount: 1000 },
  { name: 'Uncategorized', amount: 500, uncategorised: true },
]
const TRACES: readonly Scene[] = [
  opens('income of a year', { period: YEAR, months: YEAR_ROWS }, 'analytics-monthly-income'),
  opens('expenses', { flow: { to: NO_CATEGORY } }, 'analytics-monthly-expense'),
  opens('kept', { tag: true }, 'analytics-monthly-kept'),
  opens('the savings rate', { both: true, leftOut: true }, 'analytics-monthly-savings'),
  opens('a category', {}, 'ranked-bar-CAT-A'),
  opens(
    'a category of a month that is over',
    { period: OCTOBER, months: [['2026-10', 9, 8]] },
    'ranked-bar-CAT-A'
  ),
  node('a source', {}, 'left-category:CAT-I'),
  node('the entries without a category', { flow: { to: NO_CATEGORY } }, 'right-uncategorised'),
  node('what was kept', {}, 'right-kept'),
]
const day = (name: string, given: Given = {}) =>
  page(name, given, () =>
    click('[data-test-id="analytics-heatmap-card"] button[aria-label*="14"]', 1)
  )
const DAYS: readonly Scene[] = [
  day('a day with entries', {
    entries: [
      { id: 1, description: 'ENTRY-A', category_name: 'CAT-A', amount: -12.5 },
      { id: 2, description: '', category_name: 'CAT-B', amount: -7 },
      { id: 3, description: '', category_name: null, amount: -3 },
    ],
  }),
  day('a day without entries'),
  day('a day that loads', { entries: 'waits' }),
  day('a day that did not load', { entries: 'offline' }),
  day('a day of a profile shared as Totals only', { sharing: 'household_summary' }),
]

/** A visitor's own words. */
const THEIRS = [
  ...['PROFILE-A', 'PROFILE-B', 'CAT-A', 'CAT-B', 'CAT-I', 'CAT-X', 'ENTRY-A', 'TAG-A'],
  ...Array.from({ length: 9 }, (_, at) => `CAT-${at}`),
]

/** Much more went out than came in. */
const DEEP = page('a rate far below zero', { months: [['2026-12', 1000, 13_345]] })

setTheStage({ now: NOW })

describe('in English', () => {
  /** All but the year's days, which the chart itself says (dashboardViewsTexts.test.tsx). */
  const all = () => words(stage()).filter((text) => !/^\d+ \w+ \d{4}[,:]/.test(text))
  const dialog = () => words(one('[role="dialog"]'))

  it.each([
    ['the overview', OVERVIEW],
    ['the trends', TRENDS],
    ['the cash flow', FLOW],
  ] as const)('%s, as it opens', async (_name, scenes) => {
    await play(scenes, scenes[0]![0])
    expect(all()).toMatchSnapshot()
  })
  it.each([
    ['the overview', OVERVIEW],
    ['the trends', TRENDS],
    ['the cash flow', FLOW],
  ] as const)('what %s says in its other states', async (_name, scenes) => {
    expect(await whatElseIsSaid(scenes, all)).toMatchSnapshot()
  })
  it('what the trends explain, and what the mark on a bar is called', async () => {
    await play(TRENDS, TRENDS[0]![0])
    const before = words(stage()).length
    await said()
    expect({
      behindTheI: words(stage()).slice(before),
      titles: [
        ...new Set(
          [...stage().querySelectorAll('[title]')].map((mark) => mark.getAttribute('title'))
        ),
      ],
    }).toMatchSnapshot()
  })
  it.each(TRACES.map(([name]) => name))('what a figure opens to: %s', async (name) => {
    await play(TRACES, name)
    expect(dialog()).toMatchSnapshot()
  })
  it.each(DAYS.map(([name]) => name))('%s', async (name) => {
    await play(DAYS, name)
    expect(dialog()).toMatchSnapshot()
  })
  it('a savings rate far below zero, with no comma in it', async () => {
    await play([DEEP], DEEP[0])
    expect(all()).toContain('-1234.5%')
  })
})

describe('what stays', () => {
  const panel = () => words(byId('trace-drawer'))

  it('a category that is open keeps the days it was pressed for, and leads to their entries', async () => {
    await play(TRACES, 'a category')
    const pressed = panel()
    expect(pressed).toEqual(expect.arrayContaining(['December 2026', 'Counted up to']))
    setPeriod(OCTOBER)
    await settle()
    await settle()
    expect(panel()).toEqual(pressed)
    await press('trace-drawer-open-transactions')
    expect(window.location.hash).toContain('2026-12-01')
    expect(window.location.hash).not.toContain('2026-10')
  })
  it('the failure of one day is not said of the next', async () => {
    await play(DAYS, 'a day that did not load')
    const failed = words(byId('analytics-day-modal'))
    serverNowSays(
      Object.fromEntries(
        Object.keys(answersOf({}))
          .filter((address) => address.startsWith('GET /api/transactions?'))
          .map((address) => [address, 'waits' as const])
      )
    )
    await click('[data-test-id="analytics-heatmap-card"] button[aria-label*="14"]', 1)
    const next = words(byId('analytics-day-modal'))
    expect(next).not.toEqual(failed)
    strike()
    await play(DAYS, 'a day that loads')
    expect(next).toEqual(words(byId('analytics-day-modal')))
  })
})

noPlainWordIsLeft([...OVERVIEW, ...TRENDS, ...FLOW, ...TRACES, ...DAYS], THEIRS)
