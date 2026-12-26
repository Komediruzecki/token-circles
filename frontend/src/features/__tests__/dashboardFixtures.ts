/**
 * Shared by the Dashboard failure tests: invented figures for every read the page makes, which
 * widgets each read feeds, and a fetch that answers them, failing one read in a chosen way.
 *
 * Every name and amount here is made up.
 */
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'

/** Every way a read can fail that the widgets must survive. */
export const FAILURE_MODES = [
  '403 totals only',
  '403',
  '404',
  '500',
  'network down',
  'timeout',
  'malformed JSON',
] as const
export type FailureMode = (typeof FAILURE_MODES)[number]

/** What each failure mode must show: the widget's `data-widget-failure` kind. */
export const KIND_FOR: Record<FailureMode, string> = {
  '403 totals only': 'totals-only',
  '403': 'no-access',
  '404': 'not-found',
  '500': 'server',
  'network down': 'unreachable',
  timeout: 'timeout',
  'malformed JSON': 'bad-answer',
}

/** Whether the widget offers Try again for that failure. */
export const RETRY_FOR: Record<FailureMode, boolean> = {
  '403 totals only': false,
  '403': false,
  '404': false,
  '500': true,
  'network down': true,
  timeout: true,
  'malformed JSON': true,
}

/** Raw text the failing answers carry, none of which may reach the screen. */
export const RAW_TEXTS = [
  HOUSEHOLD_ACCESS.summaryOnly,
  'Summary-only',
  'D1_ERROR',
  'Profile does not belong',
  'Failed to fetch',
  'SyntaxError',
  'JSON',
  'ApiError',
]

/**
 * One read the Dashboard makes, and the widgets built from it. A widget built from two reads
 * (the budget radar: totals and budgets) is listed under both.
 */
export interface DashboardRead {
  name: string
  path: string
  /**
   * Matches only the request whose query holds this, for two reads on one path. A leading `?`
   * anchors it to the start of the query.
   */
  query?: string
  widgets: string[]
}

export const DASHBOARD_READS: DashboardRead[] = [
  {
    name: '/api/dashboard',
    path: '/api/dashboard',
    widgets: [
      'metrics',
      'deck-radar',
      'deck-transactions',
      'category-chart',
      'recent-transactions',
      'upcoming-bills',
      'income-vs-expenses',
    ],
  },
  {
    name: '/api/dashboard/charts',
    path: '/api/dashboard/charts',
    widgets: ['deck-trends', 'chart-cash-flow'],
  },
  {
    name: '/api/dashboard/net-worth',
    path: '/api/dashboard/net-worth',
    widgets: ['deck-trends', 'chart-net-worth'],
  },
  { name: '/api/analytics/sankey', path: '/api/analytics/sankey', widgets: ['deck-sankey'] },
  {
    name: '/api/analytics/daily-heatmap',
    path: '/api/analytics/daily-heatmap',
    widgets: ['deck-heatmap'],
  },
  {
    name: '/api/budgets/alerts?threshold=0',
    path: '/api/budgets/alerts',
    query: 'threshold=0',
    widgets: ['deck-radar'],
  },
  {
    name: '/api/budgets/alerts?threshold=80',
    path: '/api/budgets/alerts',
    query: 'threshold=80',
    widgets: ['budget-alerts'],
  },
  {
    name: '/api/portfolio/holdings',
    path: '/api/portfolio/holdings',
    widgets: ['deck-portfolio'],
  },
  { name: '/api/recurring', path: '/api/recurring', widgets: ['recurring-insights'] },
  // The tag filter in the header: a failed read leaves the filter out and fails no widget.
  { name: '/api/tags', path: '/api/tags', widgets: [] },
]

/**
 * Text each widget shows once its data is in: proof that a widget whose read held shows its data,
 * not a failure and not an empty state.
 */
export const DATA_PROBES: Record<string, string> = {
  metrics: '4,321.50',
  'savings-gauge': 'Savings rate',
  'deck-sankey': 'Cash flow',
  'deck-heatmap': 'Spending heatmap',
  'deck-radar': 'of budget spent',
  'deck-trends': 'Trends',
  'deck-portfolio': 'ZZQX',
  'deck-transactions': 'Corner Shop Sample',
  'category-chart': 'Spending by Category',
  'recent-transactions': 'Corner Shop Sample',
  'upcoming-bills': 'Sample Water Bill',
  'budget-alerts': 'Sample Groceries',
  'recurring-insights': 'Sample Gym Pass',
  'income-vs-expenses': 'Income vs Expenses',
  'chart-net-worth': 'Net Worth Over Time',
  'chart-cash-flow': 'Cash Flow (12 Months)',
}

/** The months the chart reads cover, ending at the test's focus month (September 2026). */
const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09']

/** The answer to each read when it holds. */
export function answerFor(path: string, query: URLSearchParams): unknown {
  switch (path) {
    case '/api/dashboard':
      return {
        totalIncome: 4321.5,
        totalExpenses: 1234.25,
        balance: 3087.25,
        incomeByCategory: [
          {
            category_id: 1,
            category_name: 'Sample Wages',
            category_color: '#3b82f6',
            total: 4321.5,
          },
        ],
        expenseByCategory: [
          {
            category_id: 2,
            category_name: 'Sample Groceries',
            category_color: '#ef4444',
            total: 1234.25,
          },
        ],
        recentTransactions: [
          {
            id: 91,
            description: 'Corner Shop Sample',
            amount: 12.5,
            type: 'expense',
            date: '2026-09-03',
            category_name: 'Sample Groceries',
          },
        ],
        upcomingBills: [
          { id: 5, name: 'Sample Water Bill', amount: 30, due_date: '2026-09-20', due_day: 20 },
        ],
      }
    case '/api/dashboard/charts':
      return {
        currency: 'EUR',
        byCategory: [],
        cashFlow: [],
        monthly: MONTHS.map((month, i) => ({ month, income: 4000 + i * 10, expense: 1200 + i })),
      }
    case '/api/dashboard/net-worth':
      return {
        totalNetWorth: 9000,
        timeline: MONTHS.map((month, i) => ({ month, balance: 8000 + i * 200 })),
      }
    case '/api/analytics/sankey':
      return {
        nodes: [
          { name: 'Income', category: 'income' },
          { name: 'Sample Groceries', category: 'expense' },
        ],
        links: [{ source: 'Income', target: 'Sample Groceries', value: 120 }],
        hasBudgets: true,
      }
    case '/api/analytics/daily-heatmap':
      return { dates: { '2026-09-03': 40, '2026-08-14': 25 } }
    case '/api/budgets/alerts':
      return query.get('threshold') === '80'
        ? {
            alerts: [
              {
                categoryName: 'Sample Groceries',
                categoryColor: '#ef4444',
                budgetAmount: 400,
                spent: 380,
                remaining: 20,
                percentage: 95,
                status: 'warning',
              },
            ],
          }
        : {
            alerts: [
              {
                categoryName: 'Sample Groceries',
                categoryColor: '#ef4444',
                budgetAmount: 400,
                spent: 120,
                remaining: 280,
                percentage: 30,
                status: 'ok',
              },
            ],
          }
    case '/api/portfolio/holdings':
      return [{ id: 3, profile_id: 1, ticker: 'ZZQX', shares: 4, purchase_price: 25 }]
    case '/api/recurring':
      return [
        {
          id: 8,
          description: 'Sample Gym Pass',
          amount: 25,
          type: 'expense',
          frequency: 'monthly',
          next_date: '2026-09-28',
          category_name: 'Sample Fitness',
          category_color: '#22c55e',
        },
      ]
    case '/api/tags':
      return [{ id: 4, name: 'sample-trip', color: '#a855f7' }]
    default:
      return []
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The failing answer for `mode`, or a thrown TypeError (no answer) or a promise that never settles. */
export function failingAnswer(mode: FailureMode): Promise<Response> {
  switch (mode) {
    case '403 totals only':
      return Promise.resolve(json({ error: HOUSEHOLD_ACCESS.summaryOnly, code: SUMMARY_ONLY }, 403))
    case '403':
      return Promise.resolve(
        json({ error: 'Profile does not belong to this user, or is invalid' }, 403)
      )
    case '404':
      return Promise.resolve(json({ error: 'Not found' }, 404))
    case '500':
      return Promise.resolve(json({ error: 'D1_ERROR: no such column: amount_sample' }, 500))
    case 'network down':
      return Promise.reject(new TypeError('Failed to fetch'))
    case 'timeout':
      return new Promise<Response>(() => {})
    case 'malformed JSON':
      return Promise.resolve(
        new Response('{"totalIncome": 12', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
  }
}

/** Whether `url` is the request `read` names. */
export function isRead(url: URL, read: Pick<DashboardRead, 'path' | 'query'>): boolean {
  if (url.pathname !== read.path) return false
  if (!read.query) return true
  return read.query.startsWith('?')
    ? url.search.startsWith(read.query)
    : url.search.includes(read.query)
}

/** The URL a fetch was asked for, whichever form it came in. */
export function urlOf(input: RequestInfo | URL): URL {
  const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input
  return new URL(raw, 'http://localhost')
}

/**
 * A fetch for the Worker: answers every read from `answerFor`, except the one `failing()` names,
 * which fails in its mode.
 */
export function workerFetch(
  failing: () => { read: Pick<DashboardRead, 'path' | 'query'>; mode: FailureMode } | null,
  answer: (path: string, query: URLSearchParams) => unknown = answerFor
) {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = urlOf(input)
    const fail = failing()
    if (fail && isRead(url, fail.read)) return failingAnswer(fail.mode)
    return json(answer(url.pathname, url.searchParams))
  }
}
