/**
 * Dashboard's overview in words: the Summary, the chart of the months, the cards below them, the notes
 * over the page, what a figure opens to, and the Progress view with the strip of badges. Each sentence
 * in English, and no plain word left in the test language. What it works out is held by
 * overview.test.tsx and its neighbours. Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { buildTransactionsApiQuery } from '../../../../../shared/transactionFilterUrl'
import { serverNowSays } from '../../../__tests__/fakeServer'
import {
  byId,
  click,
  draw,
  noPlainWordIsLeft,
  one,
  play,
  press,
  setTheStage,
  settle,
  stage,
  strike,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { openLanguage } from '../../../core/language'
import { setPeriod } from '../../../core/periodStore'
import { dueInWords, farDateWarning } from '../../billDue'
import { FOCUS_ITEMS } from '../dashboardFocus'
import DashboardRedesign from '../DashboardRedesign'
import { SUMMARY_METRIC_KEY } from '../SummaryCard'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as GuidanceModule from '../../../core/guidance'
import type * as ActivityStoreModule from '../activityStore'
import type { DashboardFocus } from '../dashboardFocus'
import type { SummaryMetric } from '../SummaryCard'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
/** What the person's own record says: their streak and badges, the circles, a payment that is missing. */
const own = vi.hoisted(() => ({
  streak: 0,
  unlocks: [] as object[],
  read: 'ready' as 'waiting' | 'failed' | 'ready',
  placement: undefined as object | null | undefined,
  missed: [] as object[],
  /** The part of the page that fails while it is drawn. */
  breaks: undefined as 'next step' | 'badges' | undefined,
}))
vi.mock('../../../core/achievementsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof AchievementsStoreModule>()),
  snapshot: () => (own.read === 'ready' ? {} : null),
  evaluationFailure: () => (own.read === 'failed' ? 'FAILURE-A' : null),
  badgesRead: () => own.read,
  refreshAchievements: () => Promise.resolve([]),
  unlocks: () => own.unlocks,
  streak: () => {
    if (own.breaks === 'badges') throw new Error('Unforeseen')
    return own.streak
  },
}))
vi.mock('../../../core/guidance', async (importOriginal) => ({
  ...(await importOriginal<typeof GuidanceModule>()),
  useGuidance: () => () =>
    own.placement === undefined ? null : { placement: own.placement, facts: {} },
}))
vi.mock('../activityStore', async (importOriginal) => ({
  ...(await importOriginal<typeof ActivityStoreModule>()),
  missedBills: () => own.missed,
  refreshActivityFeeds: () => Promise.resolve(),
}))
// These have texts and tests of their own: the header, Your next step, and the question about a payment.
vi.mock('../DashboardHeader', () => ({
  default: (props: { onRefresh: () => void }) => (
    <nav>
      {FOCUS_ITEMS.map((item) => (
        <button>{item.label}</button>
      ))}
      <button
        data-test-id="refresh"
        aria-label="REFRESH-A"
        onClick={() => {
          props.onRefresh()
        }}
      />
    </nav>
  ),
}))
vi.mock('../../../components/guidance/DashboardNextStep', () => ({
  default: () => {
    if (own.breaks === 'next step') throw new Error('Unforeseen')
    return null
  },
}))
vi.mock('../../billsRedesign/MissedPayment', () => ({ default: () => null }))

const TODAY = new Date(2026, 11, 13, 12)

type Given = {
  focus?: DashboardFocus
  metric?: SummaryMetric
  /** `/api/dashboard`, on top of a month with a little of everything. */
  figures?: object | Answer
  charts?: Answer
  worth?: Answer
  days?: Answer
  /** The month on the page, 0-based as the period has it. */
  month?: readonly [year: number, month: number]
  calendar?: Answer
  budgets?: Answer
  tag?: boolean
  streak?: number
  badges?: readonly string[]
  /** Whether the badges and circles are worked out. */
  read?: 'waiting' | 'failed' | 'ready'
  today?: Date
  placement?: object | null
  missed?: boolean
  sharing?: 'household_view' | 'household_summary'
  /** Two profiles picked: the cards of the circles name theirs. */
  both?: boolean
  /** The second of them is shared as Totals only. */
  theirTotals?: boolean
  bills?: readonly object[]
  /** The entries of November 2026. */
  november?: readonly object[]
  breaks?: 'next step' | 'badges'
}

const category = (id: number | null, name: string | null, total: number) => ({
  ...{ category_id: id, category_name: name, category_color: null, total },
})
const entry = (id: number, type: string, more = {}) => ({
  ...{ id, type, amount: 40, date: '2026-12-02', account_id: 1, ...more },
})
const bill = (id: number, name: string, next_due_date: string) => ({
  ...{ id, name, amount: 24, frequency: 'monthly', due_date: next_due_date, next_due_date },
  ...{ is_active: 1, type: 'bill', profile_id: 1 },
  ...{ category_id: null, recurring: 1, last_paid_date: null },
})
const MONTH = {
  ...{ totalIncome: 2000, totalExpenses: 1500, balance: 9000 },
  ...{ momBalanceDelta: 500, momIncomeDelta: -100, momExpenseDelta: 0, incomeByCategory: [] },
  expenseByCategory: [category(1, 'CAT-A', 1000), category(null, null, 500)],
  recentTransactions: [
    entry(1, 'expense', { description: 'ENTRY-A', category_name: 'CAT-A' }),
    entry(2, 'income'),
    entry(3, 'transfer', { category_name: 'CAT-B' }),
  ],
  upcomingBills: [bill(7, 'BILL-A', '2026-12-14'), bill(8, 'BILL-B', '2026-12-28')],
}
const NOTHING = {
  ...{ totalIncome: 0, totalExpenses: 0, balance: 0 },
  ...{ momBalanceDelta: null, momIncomeDelta: null, momExpenseDelta: null },
  ...{ expenseByCategory: [], recentTransactions: [], upcomingBills: [] },
}
const CHARTS = {
  monthly: [
    { month: '2026-11', income: 2100, expense: 1500 },
    { month: '2026-12', income: 2000, expense: 1500 },
  ],
  ...{ cashFlow: [], currency: 'EUR' },
}
const NO_CHARTS = { monthly: [], cashFlow: [], currency: 'EUR' }
const account = (id: number, name: string, balance: number) => ({
  ...{ id, name, type: 'giro', balance, currency: 'EUR', profile_id: 1 },
})
const WORTH = {
  totalNetWorth: 9000,
  timeline: [
    { month: '2026-11', balance: 8500, netChange: 0 },
    { month: '2026-12', balance: 9000, netChange: 500 },
  ],
  ...{ accounts: [account(1, 'BANK-A', 6000), account(2, 'BANK-B', 3000)] },
}
const NO_WORTH = { totalNetWorth: 0, timeline: [] }
const LOAN = { id: 5, name: 'LOAN-A', owed: 70_000, profile_id: 1 }
const PARTS = { money: 9000, property: 200_000, loans: 70_000, leftOut: 0, unanswered: [] }

const NOVEMBER = `GET ${buildTransactionsApiQuery({ from: '2026-11-01', to: '2026-11-30' }, 200, {
  sortByAmountAbs: true,
  withTotal: true,
})}`

/** Every address the page reads for the month it shows, whatever the tag. */
const answersOf = (given: Given): Record<string, Answer> => {
  const { figures = {}, today = TODAY } = given
  const month = typeof figures === 'object' ? { ...MONTH, ...figures } : figures
  const [year, at] = given.month ?? [2026, 11]
  const shown = `month=${at + 1}&year=${year}`
  // The bars end today, or with the month ahead.
  const ends = given.month
    ? `${year}-${String(at + 1).padStart(2, '0')}-31`
    : `2026-12-${today.getDate()}`
  const all: Record<string, Answer> = {
    'GET /api/dashboard/net-worth?months=12': given.worth ?? WORTH,
    'GET /api/tags': [{ id: 3, name: 'TAG-A' }],
    'GET /api/bills': given.bills ?? [],
    [NOVEMBER]: { rows: given.november ?? [], total: given.november?.length ?? 0 },
    [`GET /api/bills/calendar?year=${year}&month=${at + 1}`]: given.calendar ?? {},
    [`GET /api/budgets/summary?year=${year}&month=${at + 1}`]: given.budgets ?? [],
  }
  for (const tag of ['', '&tagId=3']) {
    all[`GET /api/dashboard?${shown}${tag}`] = month
    all[`GET /api/dashboard/charts?months=12&from=${year}-01-01&to=${ends}${tag}`] =
      given.charts ?? CHARTS
    all[`GET /api/analytics/daily-heatmap?year=${year}&type=expense${tag}`] = given.days ?? {
      dates: { [`${year}-02-14`]: 420 },
    }
  }
  return all
}

const page = (name: string, given: Given = {}, then?: () => Promise<unknown>): Scene => [
  name,
  answersOf(given),
  async () => {
    vi.setSystemTime(given.today ?? TODAY)
    __resetDataVersionsForTest()
    Object.assign(own, {
      streak: given.streak ?? 0,
      read: given.read ?? 'ready',
      placement: given.placement,
      missed: given.missed ? [bill(9, 'BILL-C', '2026-12-01')] : [],
      breaks: given.breaks,
      unlocks: (given.badges ?? []).map((id, at) => ({
        ...{ id, earnedOn: `2026-0${at + 1}-10`, unlockedAt: '2026-06-10T10:00:00Z' },
      })),
    })
    const sharing = given.sharing ? { is_owner: false, visibility: given.sharing } : {}
    const profiles = [
      { id: 1, name: 'PROFILE-A', ...sharing },
      {
        ...{ id: 2, name: 'PROFILE-B' },
        ...(given.theirTotals ? { is_owner: false, visibility: 'household_summary' } : {}),
      },
    ].slice(0, given.both ? 2 : 1)
    localStorage.setItem('selectedProfileIds', given.both ? '[1,2]' : '[1]')
    setProfiles(profiles as never)
    setCurrentProfile(profiles[0] as never)
    localStorage.setItem(SUMMARY_METRIC_KEY, given.metric ?? 'kept')
    const [year, month] = given.month ?? [2026, 11]
    setPeriod({ mode: 'month', year, month } as never)
    const query = [`focus=${given.focus ?? 'overview'}`, ...(given.tag ? ['tag=3'] : [])]
    history.replaceState(null, '', `#dashboard?${query.join('&')}`)
    setPage('dashboard')
    await draw(() => <DashboardRedesign />)
    await settle()
    await settle()
    await then?.()
    await settle()
  },
]

const everyCircle = (current: number | null, reached: number) => ({
  current,
  circles: Array.from({ length: 7 }, (_, at) => ({ circle: at + 1, reached: at < reached })),
})
const EARNED = ['first-entry', 'first-budget'] as const
/** A month that has not started, with what is known of it. */
const ahead = (name: string, given: Given = {}, then?: () => Promise<unknown>): Scene =>
  page(name, { month: [2027, 0], figures: NOTHING, ...given }, then)
const charge = (id: number, date: string) => ({ id, name: `CHARGE-${id}`, date, amount: 10 })
const calendar = (count: number) => ({
  days: {
    '2027-01-05': Array.from({ length: count }, (_, at) => charge(at + 1, '2027-01-05')),
  },
  summary: { totalAmount: count * 10 },
})

const OVERVIEW_SCENES: readonly Scene[] = [
  page('a month with a little of everything'),
  page('net worth picked, with its parts', { metric: 'networth', figures: { netWorth: PARTS } }),
  page('income picked', { metric: 'income' }),
  page('expenses picked, in one category', {
    metric: 'expenses',
    figures: { expenseByCategory: [category(1, 'CAT-A', 1500)] },
  }),
  page('no income, and nothing changed', {
    figures: { totalIncome: 0, momBalanceDelta: 0, momIncomeDelta: 0, momExpenseDelta: 40 },
  }),
  page('a hair more spent than came in', { figures: { totalExpenses: 2004 } }),
  page('no history, and nothing spent', {
    charts: NO_CHARTS,
    worth: NO_WORTH,
    figures: { expenseByCategory: [], upcomingBills: [], recentTransactions: [] },
  }),
  page('nothing at all', { figures: NOTHING, charts: NO_CHARTS, worth: NO_WORTH }),
  page('nothing in a profile shared as View only', {
    ...{ figures: NOTHING, charts: NO_CHARTS, worth: NO_WORTH, sharing: 'household_view' },
  }),
  page('a profile shared as Totals only', { sharing: 'household_summary' }),
  page('a payment that is missing, and one due today', {
    missed: true,
    figures: { upcomingBills: [bill(7, 'BILL-A', '2026-12-13'), bill(8, 'BILL-B', '2026-12-10')] },
  }),
  page('picked by a tag', { tag: true }),
  page('Subscriptions beside a tag', { tag: true, focus: 'subscriptions' }),
  page('nothing read', {
    ...{ figures: 'offline', charts: 'offline', worth: 'offline', days: 'offline' },
  }),
  page('read again, and not answered', {}, async () => {
    serverNowSays(
      Object.fromEntries(
        Object.keys(answersOf({}))
          .filter((address) => /dashboard/.test(address))
          .map((address) => [address, 'offline' as const])
      )
    )
    await press('refresh')
    await settle()
  }),
  page(
    'the question about a loan, not saved',
    {
      figures: { netWorth: { ...PARTS, loans: 0, leftOut: 70_000, unanswered: [LOAN] } },
    },
    async () => {
      serverNowSays({ 'PUT /api/loans/5': 'offline' })
      await press('net-worth-ask-count')
    }
  ),
]
const AHEAD_SCENES: readonly Scene[] = [
  ahead('six bills and a budget', { calendar: calendar(6), budgets: [{ amount: 300 }] }),
  ahead('one bill, no budget, and it starts tomorrow', {
    calendar: calendar(1),
    today: new Date(2026, 11, 31, 12),
  }),
  ahead('the bills not loaded', { calendar: 500, budgets: 500 }),
  ahead('the budget not loaded', { calendar: calendar(2), budgets: 500 }),
  ahead('neither here yet', { calendar: 'waits', budgets: 'waits' }),
]
const STRIP_SCENES: readonly Scene[] = [
  page('one month, two badges', { streak: 1, badges: EARNED }),
  page('three months, two badges', { streak: 3, badges: EARNED }),
  page('three months of a profile shared as View only', { streak: 3, sharing: 'household_view' }),
  page('the badges not here yet', { read: 'waiting' }),
  page('the badges not read', { read: 'failed' }),
]
const progress = (name: string, given: Given = {}, then?: () => Promise<unknown>): Scene =>
  page(name, { focus: 'progress', placement: everyCircle(3, 2), ...given }, then)
const PROGRESS_SCENES: readonly Scene[] = [
  progress('two circles, two badges and two months', { streak: 2, badges: EARNED }),
  progress('the first month', { streak: 1 }),
  progress('no month yet, and no circle placed', { placement: null }),
  progress('eleven months, all circles', { streak: 11, placement: everyCircle(null, 7) }),
  progress('every mark', { streak: 240 }),
  progress('beside another profile', { both: true }),
  progress('beside another profile, all circles', { both: true, placement: everyCircle(null, 7) }),
  progress('beside another profile, no circle placed', { both: true, placement: null }),
  progress('a profile shared as View only', { sharing: 'household_view', both: true }),
  progress('a profile shared as Totals only', { sharing: 'household_summary' }),
  progress('the badges earned', { badges: EARNED }, () => press('progress-badges-filter-earned')),
  progress('the badges ahead', { badges: EARNED }, () => press('progress-badges-filter-remaining')),
  progress('not here yet', { read: 'waiting', placement: undefined }),
  progress('not read', { read: 'failed', placement: undefined }),
]
/** A month of the chart, its first unless another is named. */
const month = async (part: 'bar' | 'line-point', at = 0) => {
  byId(`svg-${part}-${String(at)}`).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
}
/** What a figure opens to. It is made when it is pressed, and stays open while the language changes. */
const TRACE_SCENES: readonly Scene[] = [
  page('net worth, by account', {}, () => press('dashboard-trace-networth')),
  page('net worth, by its parts', { figures: { netWorth: PARTS } }, () =>
    press('dashboard-trace-networth')
  ),
  page('net worth, its accounts not read', { worth: 'offline' }, () =>
    press('dashboard-trace-networth')
  ),
  page('net worth, its accounts not here yet', { worth: 'waits' }, () =>
    press('dashboard-trace-networth')
  ),
  page('income', {}, () => press('dashboard-trace-income')),
  page('expenses, by category', {}, () => press('dashboard-trace-expenses')),
  page('kept', {}, () => press('dashboard-trace-kept')),
  page('a month of what was kept', {}, () => month('bar')),
  page('a month of income', { metric: 'income' }, () => month('bar')),
  page('a month of expenses', { metric: 'expenses' }, () => month('bar')),
  page('net worth at the end of a month', { metric: 'networth' }, () => month('line-point')),
  page(
    'net worth at the end of a month, with its entries',
    {
      metric: 'networth',
      november: [entry(1, 'expense', { description: 'ENTRY-A', date: '2026-11-02' })],
    },
    () => month('line-point')
  ),
  page('net worth of the month that runs', { metric: 'networth' }, () => month('line-point', 1)),
  page(
    'net worth beside a profile shared as Totals only',
    { both: true, theirTotals: true, worth: { ...WORTH, accounts: [account(1, 'BANK-A', 6000)] } },
    () => press('dashboard-trace-networth')
  ),
  page('one category', {}, () => press('ranked-bar-1')),
  page('the entries without a category', {}, () => click('[data-test-id^="ranked-bar-"]', 1)),
  page('a day', {}, () => click('[data-test-id="dashboard-year-heatgrid"] button', 0)),
]

/** What stands beside a figure or a mark while the pointer is on it. */
const over = async (id: string) => {
  byId(id).dispatchEvent(new MouseEvent('mouseenter'))
  await settle()
}
const POINTER_SCENES: readonly Scene[] = [
  page('what was kept in a month', {}, () => over('svg-bar-0')),
  page('income in a month', { metric: 'income' }, () => over('svg-bar-0')),
  page('expenses in a month', { metric: 'expenses' }, () => over('svg-bar-0')),
  page('net worth in a month', { metric: 'networth' }, () => over('svg-line-point-0')),
]
const DUE = page('the days of the month with a bill', {
  bills: [
    bill(7, 'BILL-A', '2026-12-14'),
    bill(8, 'BILL-B', '2026-12-14'),
    bill(9, 'BILL-C', '2026-12-28'),
  ],
})
/** A part of the page that fails is named in its place. */
const BROKEN_SCENES: readonly Scene[] = [
  page('the next step', { breaks: 'next step' }),
  page('the badges', { breaks: 'badges' }),
  progress('the next step in Progress', { breaks: 'next step' }),
]
const STREAK_SCENES: readonly Scene[] = [
  progress('of your own', { streak: 2 }, () => press('progress-streak-info')),
  progress('of a profile shared as View only', { sharing: 'household_view', streak: 2 }, () =>
    press('progress-streak-info')
  ),
]

/** A visitor's own words, and the names of the parts that are mocked. */
const THEIRS = [
  ...['PROFILE-A', 'PROFILE-B', 'CAT-A', 'CAT-B', 'ENTRY-A', 'BILL-A', 'BILL-B', 'BILL-C'],
  ...['BANK-A', 'BANK-B', 'LOAN-A', 'TAG-A', 'CHARGE-', 'FAILURE-A', 'REFRESH-A'],
]

setTheStage({ now: TODAY })

describe('in English', () => {
  /** All but the year's days: dashboardViewsTexts.test.tsx reads those. */
  const all = () => words(stage()).filter((text) => !/^\d+ \w+ \d{4}[,:]/.test(text))
  const drawer = () => words(one('[role="dialog"]'))

  it.each([
    ['the overview', OVERVIEW_SCENES],
    ['a month ahead', AHEAD_SCENES],
    ['Progress', PROGRESS_SCENES],
  ] as const)('%s, as it opens', async (_name, scenes) => {
    await play(scenes, scenes[0]![0])
    expect(all()).toMatchSnapshot()
  })
  it('what the overview says in its other states', async () => {
    expect(await whatElseIsSaid(OVERVIEW_SCENES, all)).toMatchSnapshot()
  })
  it('what a month ahead says in its other states', async () => {
    expect(
      await whatElseIsSaid(AHEAD_SCENES, () => words(byId('dashboard-metrics')))
    ).toMatchSnapshot()
  })
  it('what the strip of badges says', async () => {
    const said: Record<string, string[]> = {}
    for (const [name] of STRIP_SCENES) {
      await play(STRIP_SCENES, name)
      said[name] = words(byId('badge-rail'))
      strike()
    }
    expect(said).toMatchSnapshot()
  })
  it('what Progress says in its other states', async () => {
    expect(await whatElseIsSaid(PROGRESS_SCENES, all)).toMatchSnapshot()
  })
  it.each(TRACE_SCENES.map(([name]) => name))('what a figure opens to: %s', async (name) => {
    await play(TRACE_SCENES, name)
    expect(drawer()).toMatchSnapshot()
  })
  it.each(POINTER_SCENES.map(([name]) => name))('under the pointer: %s', async (name) => {
    await play(POINTER_SCENES, name)
    expect(words(byId('svg-chart-tooltip'))).toMatchSnapshot()
  })
  it('what a day with a bill is called', async () => {
    await play([DUE], DUE[0])
    const named = [...stage().querySelectorAll('[aria-hidden="true"] [title]')]
    expect(named.map((mark) => mark.getAttribute('title'))).toMatchSnapshot()
  })
  it.each(BROKEN_SCENES.map(([name]) => name))('what fails is named: %s', async (name) => {
    await play(BROKEN_SCENES, name)
    expect(words(one('[data-widget-failure]'))).toMatchSnapshot()
  })
  it.each(STREAK_SCENES.map(([name]) => name))('what the streak counts: %s', async (name) => {
    await play(STREAK_SCENES, name)
    const info = byId('progress-streak-info')
    const id = info.getAttribute('aria-controls') ?? info.getAttribute('aria-describedby')
    expect(document.getElementById(id!)!.textContent).toMatchSnapshot()
  })
  it('when a bill falls due, and how far away a date is', () => {
    expect([-12, -1, 0, 1, 2, 21].map(dueInWords)).toMatchSnapshot()
    const from = '2026-12-13'
    expect(
      [
        ['2026-12-21', 'weekly', 'bill'],
        ['2027-01-03', 'biweekly', 'subscription'],
        ['2027-02-13', 'monthly', 'bill'],
        ['2027-07-13', 'monthly', 'subscription'],
        ['2028-12-14', 'yearly', 'bill'],
        ['2026-12-13', 'monthly', 'bill'],
      ].map(([date, every, kind]) => farDateWarning(date!, every!, kind as 'bill', from))
    ).toMatchSnapshot()
  })
})

/** What a figure opened to is written again for another language, and is still the figure pressed. */
describe('an open panel keeps what it was opened with', () => {
  const HELD: readonly Scene[] = [
    page('income', {}, () => press('dashboard-trace-income')),
    page('expenses', {}, () => press('dashboard-trace-expenses')),
    page('kept', {}, () => press('dashboard-trace-kept')),
    page('one category', {}, () => press('ranked-bar-1')),
    page('of a tag', { tag: true }, () => press('dashboard-trace-expenses')),
  ]
  const november = {
    'GET /api/dashboard?month=11&year=2026': {
      ...{ ...MONTH, totalIncome: 400, totalExpenses: 222 },
      expenseByCategory: [category(1, 'CAT-A', 222)],
    },
  }

  it.each(HELD.map(([name]) => name))('%s, while the page goes to another month', async (name) => {
    await play(HELD, name)
    const opened = words(one('[role="dialog"]'))
    serverNowSays({
      ...november,
      'GET /api/dashboard?month=11&year=2026&tagId=3':
        november['GET /api/dashboard?month=11&year=2026'],
    })
    setPeriod({ mode: 'month', year: 2026, month: 10 } as never)
    await settle()
    await settle()
    expect(byId('dashboard-metrics').textContent).toContain('€222.00')
    await openLanguage('en-XA')
    await openLanguage('en')
    await settle()
    expect(words(one('[role="dialog"]'))).toEqual(opened)
    await press('trace-drawer-open-transactions')
    expect(window.location.hash).toContain('from=2026-12-01&to=2026-12-31')
  })

  it('net worth, while a profile shared as Totals only is left out', async () => {
    const [name] = TRACE_SCENES.find(([name]) => name.includes('Totals only'))!
    await play(TRACE_SCENES, name)
    const opened = words(byId('trace-drawer-breakdown'))
    expect(opened.join(' ')).toContain('PROFILE-B')
    localStorage.setItem('selectedProfileIds', '[1]')
    await openLanguage('en-XA')
    await openLanguage('en')
    await settle()
    expect(words(byId('trace-drawer-breakdown'))).toEqual(opened)
  })
})

noPlainWordIsLeft(
  [
    ...[...OVERVIEW_SCENES, ...AHEAD_SCENES, ...STRIP_SCENES, ...PROGRESS_SCENES, ...TRACE_SCENES],
    ...[...POINTER_SCENES, DUE, ...BROKEN_SCENES, ...STREAK_SCENES],
  ],
  THEIRS
)
