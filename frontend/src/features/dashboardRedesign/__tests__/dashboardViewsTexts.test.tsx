/**
 * Dashboard's Wealth, Spending and Subscriptions, with net worth's parts behind the figure and the
 * question about loans. Each sentence in English, and no plain word left in the test language.
 * Invented names and amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import { formatDate } from '../../../../../shared/dateFormat'
import {
  byId,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  stage,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import TraceDrawer from '../../../components/TraceDrawer'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { openLanguage } from '../../../core/language'
import NetWorthAsk from '../NetWorthAsk'
import { netWorthGroupsTrace } from '../netWorthParts'
import SpendingView from '../SpendingView'
import SubscriptionsView from '../SubscriptionsView'
import WealthView from '../WealthView'
import type { Scene } from '../../../__tests__/scenes'
import type * as Models from '../../../types/models'
import type { SpendingViewProps } from '../SpendingView'
import type { WealthViewProps } from '../WealthView'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)

const TODAY = new Date(2026, 11, 13, 12)

const begin = (more: object = {}) => {
  __resetDataVersionsForTest()
  setPage('dashboard')
  const profile = { id: 1, name: 'PROFILE-A', ...more }
  setProfiles([profile] as never)
  setCurrentProfile(profile as never)
}
const TOTALS_ONLY = { is_owner: false, visibility: 'household_summary' }

// --- Wealth

const months = (...netWorth: number[]) =>
  ({
    get labels() {
      return netWorth.map((_, i) => formatDate(`2026-${10 + i}`, 'month'))
    },
    monthlyLabels: netWorth.map(() => 'X'),
    income: netWorth.map(() => 0),
    expenses: netWorth.map(() => 0),
    netWorth,
  }) as Models.DashboardChartData
const wealth = async (more: Partial<WealthViewProps> = {}, profile = {}) => {
  begin(profile)
  await draw(() => (
    <WealthView
      periodLabel="PERIOD-A"
      netWorth={3000}
      monthlyData={months(1000, 2000, 3000)}
      loadingCharts={false}
      chartsError={null}
      onRetryCharts={() => {}}
      onTraceNetWorth={() => {}}
      guidance={null}
      profile={null}
      {...more}
    />
  ))
  await settle()
}
const account = (id: number, type: string, balance: number) => ({
  ...{ id, name: `BANK-${id}`, type, balance, currency: 'EUR', profile_id: 1 },
})
const ACCOUNTS = [
  account(1, 'giro', 3000),
  account(2, 'savings', 2000),
  account(3, 'ib', 1000),
  account(4, 'cash', 500),
  account(5, 'credit', -200),
  account(6, '', 0),
]
const PARTS = {
  ...{ money: 1000, property: 230_000, loans: 170_000, leftOut: 5000, unanswered: [] },
} as unknown as NonNullable<Models.DashboardMetrics['netWorth']>
const WEALTH_SCENES: Scene[] = [
  [
    'net worth up, with accounts and holdings',
    {
      'GET /api/accounts': ACCOUNTS,
      'GET /api/portfolio/holdings': [
        { id: 1, ticker: 'TICK-A', shares: 10, purchase_price: 100 },
        { id: 2, ticker: '', shares: 2, purchase_price: 50 },
      ],
    },
    () => wealth(),
  ],
  [
    'net worth down, with its parts, money lent and one of each',
    {
      'GET /api/accounts': [account(1, 'giro', 3000)],
      'GET /api/portfolio/holdings': [{ id: 1, ticker: 'TICK-A', shares: 10, purchase_price: 100 }],
    },
    () =>
      wealth({
        monthlyData: months(4000, 3000),
        netWorthDelta: { arrow: '↓', direction: 'down', amount: '€1,000.00', against: 'AGAINST-A' },
        netWorthParts: PARTS,
        peopleLoans: {
          byCurrency: [
            { currency: 'EUR', owedToYou: 120, youOwe: 30 },
            { currency: 'USD', owedToYou: 0, youOwe: 10 },
          ],
        } as never,
      }),
  ],
  [
    'net worth level, only loans left out, nothing added',
    { 'GET /api/accounts': [account(9, 'giro', 1)], 'GET /api/portfolio/holdings': [] },
    () =>
      wealth({
        monthlyData: months(3000, 3000),
        netWorthParts: { ...PARTS, property: 1, loans: 0 },
      }),
  ],
  [
    'one month alone, and no account',
    { 'GET /api/accounts': [], 'GET /api/portfolio/holdings': [] },
    () => wealth({ monthlyData: months(3000) }),
  ],
  [
    'no history',
    { 'GET /api/accounts': [], 'GET /api/portfolio/holdings': [] },
    () => wealth({ monthlyData: months() }),
  ],
  ['a profile shared as Totals only', {}, () => wealth({}, TOTALS_ONLY)],
]

const ask = (...names: string[]) =>
  draw(() => (
    <NetWorthAsk
      loans={names.map((name, i) => ({ id: i, name, owed: 1000 }))}
      busy={false}
      error={null}
      onCount={() => {}}
      onAddHome={() => {}}
      onClose={() => {}}
    />
  ))
const line = (name: string, more: object) => ({
  ...{ id: 1, name, owed: 1000, status: 'counted', property_account_id: null },
  ...more,
})
const PARTS_SCENES: Scene[] = [
  ['one loan asked about', {}, () => ask('LOAN-A')],
  ['two loans asked about', {}, () => ask('LOAN-A', 'LOAN-B')],
  [
    'the lists behind net worth',
    {},
    () =>
      draw(() => (
        <TraceDrawer
          trace={netWorthGroupsTrace({
            total: 5000,
            worth: {
              ...{ money: 3000, property: 9000, loans: 2000, leftOut: 700, asksForHome: true },
              accounts: [account(1, 'giro', 2000)],
              propertyLines: [{ id: 2, name: 'HOME-A', value: 8000, yours: 6000, counts: true }],
              loanLines: [line('Housing loan LOAN-A', {})],
            } as unknown as Models.NetWorthResponse,
            nameOf: ({ name }) => name,
            totalsOnlyNames: ['PROFILE-B', 'PROFILE-C'],
            mayAddHomeFor: () => true,
          })}
          onClose={() => {}}
        />
      )),
  ],
]

// --- Spending

const BUDGETS = 'GET /api/budgets/summary?year=2026&month=12'
const spending = async (more: Partial<SpendingViewProps> = {}, profile = {}) => {
  begin(profile)
  await draw(() => (
    <SpendingView
      period={{ mode: 'month', year: 2026, month: 11 } as never}
      periodLabel="PERIOD-A"
      year={2026}
      month={12}
      includeExcluded={false}
      tagId={null}
      metrics={null}
      yearHeatmapDays={[]}
      loadingMetrics={false}
      onCategoryTrace={() => {}}
      onDayTrace={() => {}}
      {...more}
    />
  ))
  await settle()
}
const budget = (amount: number, spent: number) => [
  { id: 1, category_id: 1, category_name: 'CAT-A', amount, spent },
]
const days = (november: number, december: number) => [
  { date: '2026-11-01', amount: november },
  { date: '2026-12-01', amount: december },
]
const metrics = (more: object) =>
  ({
    ...{ totalExpenses: 0, expenseByCategory: [], recentTransactions: [], upcomingBills: [] },
    ...more,
  }) as unknown as Models.DashboardMetrics
const over = async (id: string) => {
  byId(id).dispatchEvent(new FocusEvent('focus'))
  await settle()
}
const BILLS = [
  { id: 7, name: 'BILL-A', amount: 24, due_date: '2026-12-14', frequency: 'monthly' },
  { id: 8, name: 'BILL-B', amount: 90, due_date: '2026-12-28', frequency: 'monthly' },
]
const SPENDING_SCENES: Scene[] = [
  [
    'under the budget, and under the pace',
    { [BUDGETS]: budget(1000, 600) },
    () =>
      spending({
        yearHeatmapDays: days(800, 600),
        metrics: metrics({
          totalExpenses: 600,
          upcomingBills: BILLS,
          expenseByCategory: [{ category_id: null, category_name: null, total: 50 }],
          recentTransactions: [
            { id: 1, type: 'expense', date: '2026-12-01', amount: -40, description: 'ENTRY-A' },
            { id: 2, type: 'expense', date: '2026-12-02', amount: -20 },
            { id: 3, type: 'expense', date: '2026-12-03', amount: -10, category_name: 'CAT-A' },
          ],
        }),
      }),
  ],
  [
    'over the budget, and over the pace',
    { [BUDGETS]: budget(500, 600) },
    () => spending({ yearHeatmapDays: days(100, 600) }),
  ],
  [
    'no budget, at the same pace',
    { [BUDGETS]: [] },
    () => spending({ yearHeatmapDays: days(600, 600) }),
  ],
  [
    'nothing last month, and a year on the page',
    { [BUDGETS]: budget(1000, 600) },
    () =>
      spending({
        period: { mode: 'year', year: 2026 } as never,
        yearHeatmapDays: days(0, 600),
      }),
  ],
  [
    'what a year was spent on',
    { [BUDGETS]: [] },
    () =>
      spending({
        period: { mode: 'year', year: 2026 } as never,
        metrics: metrics({
          totalExpenses: 90,
          expenseByCategory: [{ category_id: 1, category_name: 'CAT-A', total: 90 }],
        }),
      }),
  ],
  ['nothing at all', { [BUDGETS]: [] }, () => spending()],
  [
    'the first day of a month',
    { 'GET /api/budgets/summary?year=2027&month=1': [] },
    () =>
      spending({
        ...{ year: 2027, month: 1 },
        yearHeatmapDays: [{ date: '2027-01-01', amount: 40 }],
      }),
  ],
  [
    "a bill's dot in focus",
    { [BUDGETS]: budget(1000, 600) },
    async () => {
      await spending({ metrics: metrics({ upcomingBills: BILLS }) })
      await over('budget-orbit-bill-7')
    },
  ],
  [
    "today's dot in focus",
    { [BUDGETS]: budget(1000, 600) },
    async () => {
      await spending({ metrics: metrics({ upcomingBills: BILLS }) })
      await over('budget-orbit-today')
    },
  ],
  ['spending of a profile shared as Totals only', {}, () => spending({}, TOTALS_ONLY)],
]

// --- Subscriptions

const RECURRING = 'GET /api/recurring'
const subscriptions = async (profile = {}, width = 1000) => {
  begin(profile)
  // The line lays its captions out along the width it has.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  await draw(() => <SubscriptionsView today="2026-12-13" />)
  await settle()
}
const bill = (id: number, name: string, due_date: string, frequency: string, more = {}) => ({
  ...{ id, name, due_date, frequency, amount: 12, type: 'bill', is_active: 1, profile_id: 1 },
  ...{ category_id: null, recurring: true, last_paid_date: null, next_due_date: null },
  ...more,
})
const rule = (
  id: number,
  description: string,
  next_date: string,
  frequency: string,
  more = {}
) => ({
  ...{ id, description, next_date, frequency, amount: 5, type: 'expense', profile_id: 1 },
  ...more,
})
const SUBSCRIPTION_SCENES: Scene[] = [
  [
    'charges of every kind',
    {
      'GET /api/bills': [
        bill(1, 'BILL-A', '2026-12-13', 'monthly'),
        bill(2, 'BILL-B', '2026-12-14', 'yearly', { type: 'subscription' }),
        bill(3, 'BILL-C', '2026-12-20', 'biweekly'),
        bill(4, 'Netflix', '2026-12-20', 'monthly', { type: 'subscription' }),
      ],
      [RECURRING]: [
        rule(5, 'RULE-A', '2026-12-28', 'weekly'),
        rule(6, 'RULE-B', '2027-03-01', 'daily', { category_name: 'CAT-A' }),
        rule(7, 'RULE-C', '2027-03-02', 'annual', { category_name: 'CAT-A' }),
      ],
    },
    () => subscriptions(),
  ],
  [
    'a day with two charges, opened',
    {
      'GET /api/bills': [
        bill(3, 'BILL-C', '2026-12-20', 'biweekly'),
        bill(4, 'Netflix', '2026-12-20', 'monthly', { type: 'subscription' }),
      ],
      [RECURRING]: [],
    },
    async () => {
      await subscriptions()
      await press('subs-cluster-2026-12-20')
    },
  ],
  [
    'a day with one charge, opened',
    { 'GET /api/bills': [], [RECURRING]: [rule(5, 'RULE-A', '2026-12-28', 'weekly')] },
    async () => {
      await subscriptions()
      await press('subs-day-2026-12-28')
    },
  ],
  [
    'nothing due soon',
    { 'GET /api/bills': [], [RECURRING]: [rule(5, 'RULE-A', '2027-03-01', 'monthly')] },
    () => subscriptions(),
  ],
  ['nothing recurring', { 'GET /api/bills': [], [RECURRING]: [] }, () => subscriptions()],
  [
    'the bills not loaded',
    { 'GET /api/bills': 500, [RECURRING]: [rule(5, 'RULE-A', '2026-12-28', 'weekly')] },
    () => subscriptions(),
  ],
  [
    'the recurring charges not loaded',
    { 'GET /api/bills': [bill(1, 'BILL-A', '2026-12-13', 'monthly')], [RECURRING]: 'offline' },
    () => subscriptions(),
  ],
  ['neither loaded', { 'GET /api/bills': 500, [RECURRING]: 500 }, () => subscriptions()],
  ['subscriptions of a profile shared as Totals only', {}, () => subscriptions(TOTALS_ONLY)],
]

const THEIRS = [
  ...['PROFILE-A', 'PROFILE-B', 'PROFILE-C', 'PERIOD-A', 'AGAINST-A', 'TICK-A', 'HOME-A'],
  ...['LOAN-A', 'LOAN-B', 'Housing loan', 'CAT-A', 'ENTRY-A', 'BILL-A', 'BILL-B', 'BILL-C'],
  ...['RULE-A', 'RULE-B', 'RULE-C', 'Netflix', 'BANK-', 'USD'],
]

/** What is there only on a closer look: a point in hand, a tip, a narrow line, a card that broke. */
const point = async (at: number) => {
  byId(`svg-line-point-${String(at)}`).dispatchEvent(new MouseEvent('mouseenter'))
  await settle()
}
const CLOSER: Scene[] = [
  [
    'a month of net worth in hand, and an account of no known kind',
    { 'GET /api/accounts': [account(6, '_', 400)], 'GET /api/portfolio/holdings': [] },
    async () => {
      await wealth()
      await point(1)
    },
  ],
  [
    'a day of the pace in hand',
    { [BUDGETS]: [{ id: 1, category_id: 1, category_name: null, amount: 1000, spent: 600 }] },
    async () => {
      await spending({ yearHeatmapDays: days(800, 600) })
      await point(0)
    },
  ],
  [
    'one month alone, before the figures are read',
    { 'GET /api/accounts': [], 'GET /api/portfolio/holdings': [] },
    () => wealth({ monthlyData: months(3000), figures: 'waiting' }),
  ],
  [
    'the gauge that broke',
    { 'GET /api/accounts': [], 'GET /api/portfolio/holdings': [] },
    () => wealth({ guidance: { cards: 1 } as never, profile: {} as never }),
  ],
  [
    'a line wider than its card, and what the list counts',
    {
      'GET /api/bills': [15, 21, 27].map((day) =>
        bill(day, 'BILL-A', `2026-12-${String(day)}`, 'monthly')
      ),
      [RECURRING]: [],
    },
    async () => {
      await subscriptions({}, 100)
      await press('subs-list-info')
    },
  ],
  [
    'the spending of a profile shared as Totals only, by category',
    {},
    () =>
      spending(
        {
          metrics: metrics({
            expenseByCategory: [{ category_id: 1, category_name: 'CAT-A', total: 90 }],
          }),
        },
        TOTALS_ONLY
      ),
  ],
]

setTheStage({ now: TODAY })

/** A charge the app files under Subscriptions, beside a category of that name and an unknown cadence. */
const OWN_NAMES: Scene = [
  'names of their own',
  {
    'GET /api/bills': [bill(1, 'BILL-A', '2026-12-14', 'monthly', { type: 'subscription' })],
    [RECURRING]: [
      rule(2, 'RULE-A', '2026-12-20', 'quarterly', { category_name: 'Subscriptions' }),
      rule(3, 'RULE-B', '2026-12-21', 'monthly', { category_name: 'CAT-A' }),
    ],
  },
  async () => {
    await subscriptions()
    await press('subs-day-2026-12-20')
  },
]
const bars = () => [...stage().querySelectorAll('[data-test-id^="ranked-bar-"]')]

describe('in English', () => {
  const all = () => words(stage())

  it.each([
    ['Wealth', WEALTH_SCENES],
    ['Spending', SPENDING_SCENES],
    ['Subscriptions', SUBSCRIPTION_SCENES],
  ] as const)('%s, as it opens', async (_name, scenes) => {
    await play(scenes, scenes[0]![0])
    expect(all()).toMatchSnapshot()
  })
  it.each(CLOSER)('on a closer look: %s', async (name) => {
    await play(CLOSER, name)
    // The days are read in the scenes above.
    const day = [/^\d+$/, /^Day \d+$/, /^Day \d+: /, /^\d+ \w+ 2026[:,]/]
    const said = words(document.body).filter((text) => !day.some((form) => form.test(text)))
    expect(said).toMatchSnapshot()
  })
  it('what Wealth says in its other states', async () => {
    expect(await whatElseIsSaid(WEALTH_SCENES, all)).toMatchInlineSnapshot(`
      {
        "a profile shared as Totals only": [
          "The owner shares totals only for this profile, so single transactions stay with them.",
          "The owner shares totals only for this profile, so single transactions stay with them.",
        ],
        "net worth down, with its parts, money lent and one of each": [
          "Net worth is €3,000.00, down €1,000.00 over the last 2 months.",
          "↓ €1,000 AGAINST-A",
          "Net worth is €3,000.00, down €1,000.00 over the last 2 months.",
          "Net worth is €3,000.00, down €1,000.00 over the last 2 months.",
          "€3,500",
          "€4,000",
          "Oct 2026: €4,000",
          "Nov 2026: €3,000",
          "Not counted in net worth: €120.00 owed to you, €30.00 you owe · $10.00 you owe.",
          "Who owes whom",
          "Total across 1 account",
          "Property €230,000 · Loans −€170,000 · €5,000 not counted",
          "Giro · 100.0%",
          "€1,000.00 across 1 holding at cost basis.",
          "Portfolio holdings totalling €1,000.00.",
        ],
        "net worth level, only loans left out, nothing added": [
          "Net worth stands at €3,000.00 across the last 2 months.",
          "Net worth stands at €3,000.00 across the last 2 months.",
          "Net worth stands at €3,000.00 across the last 2 months.",
          "€2,500",
          "€3,500",
          "€4,000",
          "Oct 2026: €3,000",
          "Nov 2026: €3,000",
          "Total across 1 account",
          "€1.00",
          "Property €1 · Loans of €5,000 not counted",
          "BANK-9",
          "€1.00",
          "Giro · 100.0%",
          "No portfolio holdings recorded yet.",
          "Add holdings on the Portfolio page to track positions here.",
        ],
        "no history": [
          "Current net worth stands at €3,000.00.",
          "No net worth history recorded yet.",
          "No accounts added yet.",
          "Add checking, savings, or investment accounts on the Accounts page.",
          "No portfolio holdings recorded yet.",
          "Add holdings on the Portfolio page to track positions here.",
        ],
        "one month alone, and no account": [
          "Current net worth stands at €3,000.00.",
          "Current net worth stands at €3,000.00.",
          "Current net worth stands at €3,000.00.",
          "€2,500",
          "€3,500",
          "€4,000",
          "Oct 2026: €3,000",
          "No accounts added yet.",
          "Add checking, savings, or investment accounts on the Accounts page.",
          "No portfolio holdings recorded yet.",
          "Add holdings on the Portfolio page to track positions here.",
        ],
      }
    `)
  })
  it('what Spending says in its other states', async () => {
    expect(await whatElseIsSaid(SPENDING_SCENES, all)).toMatchInlineSnapshot(`
      {
        "a bill's dot in focus": [
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€0.00",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€50",
          "€100",
          "Day 1: €0",
          "Day 2: €0",
          "Day 3: €0",
          "Day 4: €0",
          "Day 5: €0",
          "Day 6: €0",
          "Day 7: €0",
          "Day 8: €0",
          "Day 9: €0",
          "Day 10: €0",
          "Day 11: €0",
          "Day 12: €0",
          "Day 13: €0",
          "1 Dec 2026: €0.00",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "no budget, at the same pace": [
          "Set a budget to see what is left this month.",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "spent so far",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "Open Budgets",
          "At €46 a day over 13 days, spending matches last month's pace.",
          "+€0.00",
          "At €46 a day over 13 days, spending matches last month's pace.",
          "At €46 a day over 13 days, spending matches last month's pace.",
          "€200",
          "No budgets or category spending in December 2026 yet.",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "nothing at all": [
          "Set a budget to see what is left this month.",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "spent so far",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "Open Budgets",
          "No expenses recorded for December 2026 yet.",
          "€0.00",
          "€0.00",
          "€0.00",
          "No expenses recorded for December 2026 yet.",
          "No expenses recorded for December 2026 yet.",
          "€50",
          "€100",
          "Day 1: €0",
          "Day 2: €0",
          "Day 3: €0",
          "Day 4: €0",
          "Day 5: €0",
          "Day 6: €0",
          "Day 7: €0",
          "Day 8: €0",
          "Day 9: €0",
          "Day 10: €0",
          "Day 11: €0",
          "Day 12: €0",
          "Day 13: €0",
          "No budgets or category spending in December 2026 yet.",
          "1 Dec 2026: €0.00",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "nothing last month, and a year on the page": [
          "Budgets are monthly. Showing December 2026.",
          "Spent €600.00 of €1,000.00 budget (€400.00 remaining) on day 13 of 31 in December 2026. No bills due this month.",
          "Spent €600.00 of €1,000.00 budget (€400.00 remaining) on day 13 of 31 in December 2026. No bills due this month.",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€0.00",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€200",
          "No category spending in PERIOD-A yet.",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "over the budget, and over the pace": [
          "€100 over the December 2026 budget.",
          "Spent €600.00 of €500.00 budget (€100.00 over budget) on day 13 of 31 in December 2026. No bills due this month.",
          "€100 over",
          "€600 of €500",
          "Spent €600.00 of €500.00 budget (€100.00 over budget) on day 13 of 31 in December 2026. No bills due this month.",
          "At €46 a day over 13 days, you are €500 over last month's pace.",
          "€100.00",
          "+€500.00",
          "At €46 a day over 13 days, you are €500 over last month's pace.",
          "At €46 a day over 13 days, you are €500 over last month's pace.",
          "€200",
          "of €500.00",
          "(€100.00 over)",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "spending of a profile shared as Totals only": [
          "Set a budget to see what is left this month.",
          "The owner shares totals only for this profile, so single transactions stay with them.",
          "No expenses recorded for December 2026 yet.",
          "€0.00",
          "€0.00",
          "€0.00",
          "No expenses recorded for December 2026 yet.",
          "No expenses recorded for December 2026 yet.",
          "€50",
          "€100",
          "Day 1: €0",
          "Day 2: €0",
          "Day 3: €0",
          "Day 4: €0",
          "Day 5: €0",
          "Day 6: €0",
          "Day 7: €0",
          "Day 8: €0",
          "Day 9: €0",
          "Day 10: €0",
          "Day 11: €0",
          "Day 12: €0",
          "Day 13: €0",
          "No budgets or category spending in December 2026 yet.",
          "1 Dec 2026: €0.00",
          "The owner shares totals only for this profile, so single transactions stay with them.",
        ],
        "the first day of a month": [
          "Set a budget to see what is left this month.",
          "Spent €0.00 in January 2027 with no monthly budget set, day 1 of 31. No bills due this month.",
          "Today: day 1 of 31",
          "spent so far",
          "Day 1 of 31",
          "Day 1 of 31",
          "Spent €0.00 in January 2027 with no monthly budget set, day 1 of 31. No bills due this month.",
          "Open Budgets",
          "At €40 a day over 1 day, you have spent €40 in January 2027.",
          "€40.00",
          "€40.00",
          "€0.00",
          "At €40 a day over 1 day, you have spent €40 in January 2027.",
          "At €40 a day over 1 day, you have spent €40 in January 2027.",
          "€20",
          "€40",
          "Day 1: €40",
          "€40",
          "No budgets or category spending in January 2027 yet.",
          "January 2027",
          "Daily spending in January 2027.",
          "1 Jan 2027, future date",
          "2 Jan 2027, future date",
          "3 Jan 2027, future date",
          "4 Jan 2027, future date",
          "5 Jan 2027, future date",
          "6 Jan 2027, future date",
          "7 Jan 2027, future date",
          "8 Jan 2027, future date",
          "9 Jan 2027, future date",
          "10 Jan 2027, future date",
          "11 Jan 2027, future date",
          "12 Jan 2027, future date",
          "13 Jan 2027, future date",
          "14 Jan 2027, future date",
          "15 Jan 2027, future date",
          "16 Jan 2027, future date",
          "17 Jan 2027, future date",
          "18 Jan 2027, future date",
          "19 Jan 2027, future date",
          "20 Jan 2027, future date",
          "21 Jan 2027, future date",
          "22 Jan 2027, future date",
          "23 Jan 2027, future date",
          "24 Jan 2027, future date",
          "25 Jan 2027, future date",
          "26 Jan 2027, future date",
          "27 Jan 2027, future date",
          "28 Jan 2027, future date",
          "29 Jan 2027, future date",
          "30 Jan 2027, future date",
          "31 Jan 2027, future date",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "today's dot in focus": [
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€0.00",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "At €46 a day over 13 days, you have spent €600 in December 2026.",
          "€50",
          "€100",
          "Day 1: €0",
          "Day 2: €0",
          "Day 3: €0",
          "Day 4: €0",
          "Day 5: €0",
          "Day 6: €0",
          "Day 7: €0",
          "Day 8: €0",
          "Day 9: €0",
          "Day 10: €0",
          "Day 11: €0",
          "Day 12: €0",
          "Day 13: €0",
          "1 Dec 2026: €0.00",
          "No expenses recorded in PERIOD-A yet.",
        ],
        "what a year was spent on": [
          "Set a budget to see what is left this month.",
          "Budgets are monthly. Showing December 2026.",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "spent so far",
          "Spent €0.00 in December 2026 with no monthly budget set, day 13 of 31. No bills due this month.",
          "Open Budgets",
          "No expenses recorded for December 2026 yet.",
          "€0.00",
          "€0.00",
          "€0.00",
          "No expenses recorded for December 2026 yet.",
          "No expenses recorded for December 2026 yet.",
          "€50",
          "€100",
          "Day 1: €0",
          "Day 2: €0",
          "Day 3: €0",
          "Day 4: €0",
          "Day 5: €0",
          "Day 6: €0",
          "Day 7: €0",
          "Day 8: €0",
          "Day 9: €0",
          "Day 10: €0",
          "Day 11: €0",
          "Day 12: €0",
          "Day 13: €0",
          "Category spending in PERIOD-A.",
          "€90.00",
          "1 Dec 2026: €0.00",
          "No expenses recorded in PERIOD-A yet.",
        ],
      }
    `)
  })
  it('a category of the same name is one bar, and an unknown cadence has its capital', async () => {
    await play([OWN_NAMES], OWN_NAMES[0])
    expect(bars().map((bar) => words(bar))).toMatchInlineSnapshot(`
      [
        [
          "Subscriptions",
          "€17.00",
        ],
        [
          "CAT-A",
          "€5.00",
        ],
      ]
    `)
    expect(all().join(' ')).toContain('Quarterly')
  })
  it('what the app files a charge under has one picture in every language', async () => {
    await play([OWN_NAMES], OWN_NAMES[0])
    const picture = () => bars()[0]!.querySelector('svg')!.outerHTML
    const english = picture()
    await openLanguage('en-XA')
    await settle()
    expect(picture()).toBe(english)
  })
  it('what Subscriptions says in its other states', async () => {
    expect(await whatElseIsSaid(SUBSCRIPTION_SCENES, all)).toMatchInlineSnapshot(`
      {
        "a day with one charge, opened": [
          "€5.00 due across 1 charge between 13 Dec 2026 and 12 Jan 2027.",
          "1 charge in the next 30 days",
          "Charges on 28 Dec 2026",
          "28 Dec 2026 · 1 charge · €5.00",
          "Close",
          "Weekly · Subscriptions",
          "€21.67",
          "€260 a year · 1 item",
          "Monthly recurring spend by category (€21.67 a month).",
          "€21.67",
        ],
        "a day with two charges, opened": [
          "€24.00 due across 2 charges between 13 Dec 2026 and 12 Jan 2027.",
          "€24.00",
          "2 charges in the next 30 days",
          "Charges on 20 Dec 2026",
          "20 Dec 2026 · 2 charges · €24.00",
          "Close",
          "Biweekly · Bills",
          "Monthly · Streaming",
          "€456 a year · 2 items",
          "Monthly recurring spend by category (€38.00 a month).",
          "€26.00",
        ],
        "neither loaded": [
          "Couldn't load this.",
          "Try again",
          "Couldn't load this.",
          "Try again",
          "Couldn't load this.",
          "Try again",
        ],
        "nothing due soon": [
          "No recurring charges due in the next 30 days.",
          "Nothing scheduled between 13 Dec 2026 and 12 Jan 2027.",
          "€60 a year · 1 item",
          "Monthly recurring spend by category (€5.00 a month).",
          "€5.00/mo",
        ],
        "nothing recurring": [
          "No recurring charges due in the next 30 days.",
          "No recurring items yet.",
          "Add bills or recurring expenses to see upcoming charges here.",
          "No recurring bills or subscriptions yet.",
          "No recurring bills or subscriptions yet.",
          "Track regular bills on the Bills page to plan the month ahead.",
        ],
        "subscriptions of a profile shared as Totals only": [
          "No recurring charges due in the next 30 days.",
          "The owner shares totals only for this profile, so single transactions stay with them.",
          "The owner shares totals only for this profile, so single transactions stay with them.",
          "The owner shares totals only for this profile, so single transactions stay with them.",
        ],
        "the bills not loaded": [
          "Your bills didn't load, so this shows your recurring charges only.",
          "Try again",
          "€5.00 due across 1 charge between 13 Dec 2026 and 12 Jan 2027.",
          "1 charge in the next 30 days",
          "€21.67",
          "€260 a year · 1 item",
          "Monthly recurring spend by category (€21.67 a month).",
          "€21.67",
        ],
        "the recurring charges not loaded": [
          "Your recurring charges didn't load, so this shows your bills only. You're offline. Reconnect and try again.",
          "Try again",
          "€12.00 due across 1 charge between 13 Dec 2026 and 12 Jan 2027.",
          "1 charge in the next 30 days",
          "€144 a year · 1 item",
          "Monthly recurring spend by category (€12.00 a month).",
        ],
      }
    `)
  })
  it.each(PARTS_SCENES.map(([name]) => name))('%s', async (name) => {
    await play(PARTS_SCENES, name)
    expect(words(document.body)).toMatchSnapshot()
  })
})

noPlainWordIsLeft(
  [...WEALTH_SCENES, ...PARTS_SCENES, ...SPENDING_SCENES, ...SUBSCRIPTION_SCENES, ...CLOSER],
  THEIRS
)
