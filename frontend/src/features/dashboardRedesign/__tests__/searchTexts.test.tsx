/**
 * Search in words: before anything is typed, each place it looks in, what a row of each kind says, the views
 * and the pages it finds, and nothing found. Each sentence in English, and no plain word left in the test
 * language. How it ranks and what a press opens is held by searchActivity.test.tsx. Invented names and
 * amounts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  draw,
  keep,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type as typeIn,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { setPeriod } from '../../../core/periodStore'
import SearchPanel from '../SearchPanel'
import type { Answer } from '../../../__tests__/fakeServer'
import type { Scene } from '../../../__tests__/scenes'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'

vi.mock(
  '../../../core/apiFetch',
  async () => (await import('../../../__tests__/fakeServer')).apiFetchModule
)
vi.mock('../../../core/achievementsStore', async (original) => ({
  ...(await original<typeof AchievementsStoreModule>()),
  unlocks: () => [
    { id: 'first-entry', earnedOn: '2026-06-10', unlockedAt: '2026-06-10T10:00:00Z' },
  ],
  snapshot: () => null,
}))

const own = { profile_id: 1, created_at: '' }
const category = (id: number, name: string, type = 'expense', excluded = false) => ({
  ...{ ...own, id, name, type, icon: '', color: '#888888', parent_id: null, essential: null },
  ...{ tax_deductible: false, exclude_from_totals: excluded, kind: null },
})
const entry = (id: number, type: string, description: string, category_id: number | null) => ({
  ...{ ...own, id, type, description, category_id, date: '2026-12-10', amount: 12.5, notes: '' },
  ...{ beneficiary: 'SHOP-A', payor: '', currency: 'EUR', amount_local: null, exchange_rate: 1 },
  ...{ updated_at: '' },
})
const bill = (id: number, name: string, frequency: string, type: string) => ({
  ...{ ...own, id, name, frequency, type, amount: 9.99, due_date: '2026-12-20', category_id: null },
  ...{ recurring: true, last_paid_date: null, next_due_date: '2026-12-20', is_active: true },
})
const repeating = (id: number, description: string, frequency: string, category_name?: string) => ({
  ...{ ...own, id, description, frequency, category_name, type: 'expense', amount: 5 },
})
const loan = (id: number, name: string, rate?: number) => ({
  ...{ ...own, id, name, principal: 9000, interest_rate: 4.25, start_date: '2025-01-01' },
  ...{ term_months: 60, remaining_balance: 7500, current_rate: rate },
})
const account = (id: number, type: string) => ({
  ...{
    id,
    type,
    name: `ACCOUNT-${id}`,
    currency: 'EUR',
    balance: id === 5 ? -80 : 1200,
    profile_id: 1,
  },
})
const goal = (id: number, name: string, notes: string) => ({
  ...{ ...own, id, name, notes, target_amount: 2000, current_amount: 500, deadline: null },
})

const ALL: Record<string, Answer> = {
  'GET /api/transactions?limit=500': [
    entry(1, 'expense', 'ENTRY-A', 1),
    entry(2, 'income', '', 4),
    entry(3, 'transfer', '', null),
  ],
  'GET /api/bills': [
    bill(1, 'BILL-A', 'monthly', 'bill'),
    bill(2, 'BILL-B', 'yearly', 'subscription'),
    bill(3, 'BILL-C', 'weekly', 'bill'),
    bill(4, 'BILL-D', 'biweekly', 'bill'),
  ],
  'GET /api/recurring': [
    repeating(1, 'AGAIN-A', 'monthly', 'CAT-A'),
    repeating(2, 'AGAIN-B', 'daily'),
    repeating(3, 'AGAIN-C', 'weekly'),
  ],
  'GET /api/loans': [loan(1, 'LOAN-A', 4.25), loan(2, 'LOAN-B')],
  'GET /api/accounts': ['giro', 'savings', 'ib', 'cash', 'credit', 'property', 'later'].map(
    (type, at) => account(at + 1, type)
  ),
  'GET /api/savings-goals': [goal(1, 'GOAL-A', ''), goal(2, 'GOAL-B', 'NOTE-A'), goal(3, '', '')],
  'GET /api/categories': [
    category(1, 'CAT-A'),
    category(2, 'CAT-B'),
    category(3, 'CAT-X', 'expense', true),
    category(4, 'CAT-I', 'income'),
    category(5, 'CAT-J', 'income'),
  ],
  'GET /api/budgets/zero-based?month=2026-12': {
    allocations: [
      { category_id: 1, category_name: 'CAT-A', amount: 200, spent: 250 },
      { category_id: 2, category_name: 'CAT-B', amount: 0, spent: 30 },
      { category_id: 4, category_name: 'CAT-I', amount: 0, spent: 1800 },
    ],
  },
}
const NOTHING = Object.fromEntries(
  Object.keys(ALL).map((address) => [address, address.includes('zero') ? {} : []])
)
const FAILED = Object.fromEntries(Object.keys(ALL).map((address) => [address, 'offline' as const]))
const WAITS = Object.fromEntries(Object.keys(ALL).map((address) => [address, 'waits' as const]))

const search = (text: string) => typeIn('[data-test-id="dashboard-search-input"]', text)
const scope = (id: string) => press(`search-scope-${id}`)
const scene = (
  name: string,
  then?: () => Promise<unknown>,
  { answers = ALL, sharing = {} as object, recent = [] as string[] } = {}
): Scene => [
  name,
  answers,
  async () => {
    const profile = { id: 1, name: 'PROFILE-A', ...sharing }
    setProfiles([profile] as never)
    setCurrentProfile(profile as never)
    setPeriod({ mode: 'month', year: 2026, month: 11 })
    setPage('dashboard')
    if (recent.length > 0)
      localStorage.setItem('dashboard_recent_searches_v1:1', JSON.stringify(recent))
    await draw(() => <SearchPanel focus="overview" onSelectFocus={() => {}} onClose={() => {}} />)
    await settle()
    await settle()
    await then?.()
    await settle()
  },
]
const LOOKED_AT = { is_owner: false, visibility: 'household_view' }
const TOTALS = { is_owner: false, visibility: 'household_summary' }

const WHERE = ['categories', 'transactions', 'bills', 'loans', 'accounts', 'goals'] as const
/** What a visitor types, for each view and each page. */
const FINDS = [
  ...[
    'orbit',
    'schedule',
    'holdings',
    'streak',
    'ledger',
    'allocations',
    'calendar',
    'payoff',
    'banks',
  ],
  ...['emergency', 'sankey', 'fire', 'stocks', 'upload', 'duplicate', 'repaid', 'theme'],
]
const SCENES: readonly Scene[] = [
  scene('before anything is typed', undefined, { recent: ['TYPED-A'] }),
  scene('something is typed', () => search('ENTRY-A')),
  ...WHERE.map((id) => scene(`only ${id}`, () => scope(id))),
  scene('only badges', () => scope('badges')),
  scene('a category of a profile that is only looked at', () => scope('categories'), {
    sharing: LOOKED_AT,
  }),
  scene('nothing found', () => search('zzzz')),
  scene('nothing here yet', () => scope('loans'), { answers: NOTHING }),
  scene('the reads failed', () => search('zzzz'), { answers: FAILED }),
  scene('not read yet', () => scope('loans'), { answers: WAITS }),
  scene('Totals only', undefined, { sharing: TOTALS }),
  scene('nothing found, Totals only', () => search('zzzz'), { sharing: TOTALS }),
]
/** The rows for the views and the pages, one search after the other. */
const PAGES_FOUND = scene('the views and the pages', async () => {
  for (const text of FINDS) {
    await search(text)
    keep('[data-test-id="dashboard-search-results"]')()
  }
})

/** A visitor's own words. */
const THEIRS = [
  ...['PROFILE-A', 'TYPED-A', 'ENTRY-A', 'SHOP-A', 'NOTE-A', 'zzzz'],
  ...['CAT-A', 'CAT-B', 'CAT-X', 'CAT-I', 'CAT-J', 'LOAN-A', 'LOAN-B', 'GOAL-A', 'GOAL-B'],
  ...['BILL-A', 'BILL-B', 'BILL-C', 'BILL-D', 'AGAIN-A', 'AGAIN-B', 'AGAIN-C'],
  ...[1, 2, 3, 4, 5, 6, 7].map((id) => `ACCOUNT-${id}`),
]

setTheStage({ now: new Date(2026, 11, 13, 12) })

describe('in English', () => {
  it('before anything is typed', async () => {
    await play(SCENES, SCENES[0]![0])
    expect(words(stage())).toMatchSnapshot()
  })
  it('what it says once it looks', async () => {
    expect(await whatElseIsSaid(SCENES)).toMatchSnapshot()
  })
  it('the order the views and the pages are listed in, and by what an account is found', async () => {
    await play([scene('looking')], 'looking')
    const found = async (text: string, kind: string) => {
      await search(text)
      const rows = [...stage().querySelectorAll('[role="option"]')]
      return rows.map((row) => row.id.slice(11)).filter((id) => id.startsWith(`${kind}:`))
    }
    const by: Record<string, string[]> = {}
    for (const text of ['dashboard', 'savings', 's', 't', 'or']) by[text] = await found(text, 'nav')
    for (const text of ['investment', 'ib', 'other account', 'later'])
      by[text] = await found(text, 'account')
    expect(by).toMatchInlineSnapshot(`
      {
        "dashboard": [
          "nav:focus-spending",
          "nav:focus-subscriptions",
        ],
        "ib": [
          "account:3",
          "account:5",
          "account:1",
          "account:2",
        ],
        "investment": [
          "account:3",
        ],
        "later": [],
        "or": [
          "nav:focus-wealth",
          "nav:page-portfolio",
          "nav:page-import",
          "nav:focus-spending",
          "nav:page-loans",
          "nav:page-analytics",
          "nav:page-retirement",
          "nav:page-people",
        ],
        "other account": [
          "account:7",
        ],
        "s": [
          "nav:focus-spending",
          "nav:focus-subscriptions",
          "nav:page-goals",
          "nav:page-settings",
        ],
        "savings": [
          "nav:page-goals",
          "nav:focus-wealth",
          "nav:page-accounts",
        ],
        "t": [
          "nav:page-transactions",
          "nav:page-transfer-reviews",
        ],
      }
    `)
  })
  it('what finds a view or a page, and what its row says', async () => {
    await play([scene('looking')], 'looking')
    const found: Record<string, string[]> = {}
    for (const text of FINDS) {
      await search(text)
      const rows = [...stage().querySelectorAll('[role="option"]')]
      found[text] = rows
        .filter((row) => row.id.startsWith('search-opt-nav:'))
        .map((row) => `${row.id.slice(15)} | ${row.textContent}`)
    }
    expect(found).toMatchSnapshot()
  })
})

noPlainWordIsLeft([...SCENES, PAGES_FOUND], THEIRS)
