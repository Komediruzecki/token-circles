import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as PeriodModule from '../../../core/periodStore'

const mockApiGet = vi.fn()
const mockApiHouseholdGet = vi.fn()
const mockApiPost = vi.fn()
const mockApiPut = vi.fn()
const mockApiDelete = vi.fn()
const mockGetCategories = vi.fn()
const mockGetTransactions = vi.fn()
const mockGetAccounts = vi.fn()
const mockGetBills = vi.fn()
const mockGetRecurring = vi.fn()
const mockGetLoans = vi.fn()
const mockGetGoals = vi.fn()

// The Accounts page reads the profile list through the read it shares with App
// (core/profileList.ts).
vi.mock('../../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Personal' }])),
  freshProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Personal' }])),
}))

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiGet: (...args: unknown[]) => mockApiGet(...args),
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
    apiPut: (...args: unknown[]) => mockApiPut(...args),
    apiDelete: (...args: unknown[]) => mockApiDelete(...args),
    showToast: vi.fn(),
  }
})

import { api } from '../../../core/api'

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    gatedSource: (_page: string, source: () => unknown) => source,
    refetchOnActive: (_page: string, _track: () => void, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

vi.mock('../../../core/periodStore', async (importOriginal) => {
  const actual = await importOriginal<typeof PeriodModule>()
  const p = { mode: 'month' as const, year: 2026, month: 11 }
  return {
    ...actual,
    usePeriod: () => ({
      period: () => p,
      setPeriod: vi.fn(),
      step: vi.fn(),
      helpers: {
        label: () => 'December 2026',
      },
    }),
  }
})

import { coreFontSizeFor, wholeMoney } from '../../accountsRedesign/AccountCircles'
import AccountsRedesign from '../../accountsRedesign/AccountsRedesign'
import BudgetsRedesign from '../../budgetsRedesign/BudgetsRedesign'
import CategoriesRedesign from '../../categoriesRedesign/CategoriesRedesign'
import SearchPanel from '../../dashboardRedesign/SearchPanel'

let dispose: (() => void) | undefined

beforeEach(() => {
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '#dashboard')
  mockApiGet.mockReset()
  mockApiHouseholdGet.mockReset()
  mockApiPost.mockReset()
  mockApiPut.mockReset()
  mockApiDelete.mockReset()
  mockGetCategories.mockReset()
  mockGetTransactions.mockReset()
  mockGetAccounts.mockReset()
  mockGetBills.mockReset()
  mockGetRecurring.mockReset()
  mockGetLoans.mockReset()
  mockGetGoals.mockReset()

  vi.spyOn(api, 'getCategories').mockImplementation(
    (...args: unknown[]) => mockGetCategories(...args) as Promise<never>
  )
  vi.spyOn(api, 'getTransactions').mockImplementation(
    (...args: unknown[]) => mockGetTransactions(...args) as Promise<never>
  )
  vi.spyOn(api, 'getAccounts').mockImplementation(
    (...args: unknown[]) => mockGetAccounts(...args) as Promise<never>
  )
  vi.spyOn(api, 'getBills').mockImplementation(
    (...args: unknown[]) => mockGetBills(...args) as Promise<never>
  )
  vi.spyOn(api, 'getRecurring').mockImplementation(
    (...args: unknown[]) => mockGetRecurring(...args) as Promise<never>
  )
  vi.spyOn(api, 'getLoans').mockImplementation(
    (...args: unknown[]) => mockGetLoans(...args) as Promise<never>
  )
  vi.spyOn(api, 'getGoals').mockImplementation(
    (...args: unknown[]) => mockGetGoals(...args) as Promise<never>
  )
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '#dashboard')
})

describe('Wave-2 redesigned pages and smart search', () => {
  it('formats AccountCircles center totals in whole units with adaptive sizing for 4-to-9-digit totals', () => {
    const label = wholeMoney(170264.3)
    expect(label).not.toMatch(/[.,]\d{2}$/)
    expect(label).toContain('170')
    expect(coreFontSizeFor('€1,200')).toBe(28)
    expect(coreFontSizeFor('€170,264')).toBe(28)
    expect(coreFontSizeFor('€1,702,640')).toBe(24)
    expect(coreFontSizeFor('€170,264,300')).toBe(20)
  })

  it('renders AccountsRedesign with whole-unit circles, unified KPI strip, single warm touch, and slide-over drawer', async () => {
    const mockAccounts = [
      {
        id: 1,
        name: 'Main Checking',
        type: 'giro',
        balance: 14200.45,
        currency: 'EUR',
        bank_name: 'Nordbank',
        profile_id: 1,
        anchor_date: '2026-12-10',
        anchor_source: 'user',
        flagged_anchors: 1,
      },
      {
        id: 2,
        name: 'Emergency Reserve',
        type: 'savings',
        balance: 28600.2,
        currency: 'EUR',
        bank_name: 'Adria Bank',
        profile_id: 1,
      },
      {
        id: 3,
        name: 'Travel Visa',
        type: 'credit',
        balance: -3436.15,
        currency: 'EUR',
        bank_name: 'EuroDirect',
        credit_limit: 19000,
        profile_id: 1,
      },
    ]
    const mockTx = [
      {
        id: 91,
        description: 'Market Fresh',
        amount: 64.2,
        date: '2026-12-12',
        type: 'expense',
        account_id: 1,
        category_name: 'Groceries',
      },
    ]
    mockApiGet.mockImplementation(async (url: string) => {
      if (url === '/api/accounts') return mockAccounts
      if (url.includes('/api/transactions')) return mockTx
      if (url.includes('/api/profiles')) return [{ id: 1, name: 'Personal' }]
      if (url.includes('/api/import/waiting')) return { checks: [], items: [] }
      if (url.includes('/api/balance-checks')) return { checks: [] }
      return {}
    })

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <AccountsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="accounts-header"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="accounts-summary"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="account-circles-total"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="account-card"]').length).toBe(3)
    })

    // Center ring total has zero cents and zero SVG glow filters; zero duplicate view-only banner.
    const totalText =
      host.querySelector('[data-test-id="account-circles-total"]')?.textContent ?? ''
    expect(totalText).not.toMatch(/[.,]\d{2}$/)
    expect(host.querySelectorAll('filter').length).toBe(0)
    expect(host.querySelectorAll('[data-test-id="view-only-banner"]').length).toBe(0)

    // Clicking Main Checking opens AccountDetailDrawer showing exact cents and recent activity.
    ;(host.querySelector('[data-test-id="account-name"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="account-detail-drawer"]')).not.toBeNull()
    })
    const exactText = host.querySelector('[data-test-id="drawer-exact-balance"]')?.textContent ?? ''
    expect(exactText).toContain('45')
    expect(host.textContent).not.toContain('Whole unit:')
    expect(host.textContent).toContain('Market Fresh')
  })

  it('renders CategoriesRedesign compact rows, search filter, and Set budget jump', async () => {
    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/categories')) {
        return [
          {
            id: 10,
            name: 'Housing',
            type: 'expense',
            color: '#6e9bff',
            icon: 'home',
            kind: 'need',
          },
          {
            id: 11,
            name: 'Books',
            type: 'expense',
            color: '#9b82f3',
            icon: 'book',
            kind: 'want',
            exclude_from_totals: false,
          },
          {
            id: 12,
            name: 'Reimbursable',
            type: 'expense',
            color: '#7d91b5',
            icon: 'tag',
            exclude_from_totals: true,
          },
          { id: 20, name: 'Salary', type: 'income', color: '#2fb886', icon: 'wallet' },
        ]
      }
      if (url.includes('/api/budgets/zero-based')) {
        return {
          allocations: [
            { category_id: 10, allocated: 1100, spent: 1100 },
            { category_id: 11, allocated: 0, spent: 28 },
          ],
        }
      }
      return []
    })

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <CategoriesRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="categories-header"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="category-card"]').length).toBe(3)
    })

    // Excluded badge and Set budget CTA render cleanly; zero duplicate view-only-banner.
    expect(host.querySelector('[data-test-id="category-excluded-badge"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="category-set-budget-11"]')).not.toBeNull()
    expect(host.querySelectorAll('[data-test-id="view-only-banner"]').length).toBe(0)

    // Clicking Set budget writes the #budgets?focusCategory=11 deep-link.
    ;(host.querySelector('[data-test-id="category-set-budget-11"]') as HTMLButtonElement).click()
    expect(window.location.hash).toBe('#budgets?focusCategory=11')
  })

  it('filters BudgetsRedesign allocations and highlights focusCategory from URL hash', async () => {
    window.history.replaceState(null, '', '#budgets?focusCategory=11')
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/budgets/zero-based/summary')) {
        return { income: 5460, total_budget: 2200, total_spent: 1580, remaining: 620 }
      }
      if (url.includes('/api/budgets/zero-based')) {
        return {
          allocations: [
            {
              budget_id: 1,
              category_id: 10,
              category_name: 'Housing',
              category_color: '#6e9bff',
              category_icon: null,
              amount: 1400,
              allocated: 1400,
              spent: 1200,
              remaining_budget: 200,
              percent_used: 86,
              status: 'ok',
              can_allocate: true,
              is_budgeted: true,
              rollover_enabled: false,
            },
            {
              budget_id: 2,
              category_id: 11,
              category_name: 'Groceries',
              category_color: '#2fb886',
              category_icon: null,
              amount: 800,
              allocated: 800,
              spent: 380,
              remaining_budget: 420,
              percent_used: 48,
              status: 'ok',
              can_allocate: true,
              is_budgeted: true,
              rollover_enabled: false,
            },
            {
              budget_id: null,
              category_id: 12,
              category_name: 'Books',
              category_color: '#9b82f3',
              category_icon: null,
              amount: 0,
              allocated: 0,
              spent: 28,
              remaining_budget: -28,
              percent_used: 0,
              status: 'ok',
              can_allocate: true,
              is_budgeted: false,
              rollover_enabled: false,
            },
          ],
        }
      }
      return null
    })
    mockApiHouseholdGet.mockResolvedValue([])

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <BudgetsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-focused="true"]')).not.toBeNull()
    })
    expect(window.location.hash).toBe('#budgets')

    // Filter Unbudgeted -> shows Books only.
    ;(host.querySelector('[data-test-id="budgets-filter-unbudgeted"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="budgets-allocation-row"]').length).toBe(1)
    })
  })

  it('surfaces Categories with live budget progress and Set budget quick action in Dashboard SearchPanel', async () => {
    mockGetCategories.mockResolvedValue([
      { id: 11, name: 'Groceries', type: 'expense', color: '#2fb886', icon: 'shopping-cart' },
      { id: 20, name: 'Salary', type: 'income', color: '#6e9bff', icon: 'wallet' },
      { id: 21, name: 'Lent', type: 'expense', color: '#aa5500', exclude_from_totals: 1 },
    ])
    mockGetTransactions.mockResolvedValue([
      {
        id: 1,
        description: 'Market Fresh Groceries',
        amount: 84.2,
        date: '2026-12-12',
        type: 'expense',
        category_id: 11,
        category_name: 'Groceries',
      },
    ])
    mockGetAccounts.mockResolvedValue([])
    mockGetBills.mockResolvedValue([])
    mockGetRecurring.mockResolvedValue([])
    mockGetLoans.mockResolvedValue([])
    mockGetGoals.mockResolvedValue([])
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/budgets/zero-based')) {
        return {
          allocations: [{ category_id: 11, allocated: 800, spent: 380 }],
        }
      }
      return null
    })

    const onClose = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <SearchPanel focus="overview" onSelectFocus={vi.fn()} onClose={onClose} />,
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="search-scope-categories"]')).not.toBeNull()
    })

    // Clicking Categories scope immediately lists categories without typing.
    ;(host.querySelector('[data-test-id="search-scope-categories"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="search-category-11"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="search-set-budget-11"]')).not.toBeNull()
    })
    // Budgets has no row for a category kept out of totals: its entries are what it offers.
    const lent = host.querySelector<HTMLElement>('[data-test-id="search-category-21"]')!
    expect(lent.textContent).toContain('Excluded from totals')
    expect(lent.querySelector('[data-test-id="search-set-budget-21"]')).toBeNull()
    expect(lent.querySelector('[data-test-id="search-category-entries-21"]')).not.toBeNull()

    // Switching back to All and typing a prefix also surfaces the rich category card.
    ;(host.querySelector('[data-test-id="search-scope-all"]') as HTMLButtonElement).click()
    const input = host.querySelector('[data-test-id="dashboard-search-input"]') as HTMLInputElement
    input.value = 'Grocer'
    input.dispatchEvent(new Event('input', { bubbles: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="search-category-11"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="search-set-budget-11"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="search-category-entries-11"]')).not.toBeNull()
    })

    ;(host.querySelector('[data-test-id="search-set-budget-11"]') as HTMLButtonElement).click()
    expect(window.location.hash).toBe('#budgets?focusCategory=11')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
