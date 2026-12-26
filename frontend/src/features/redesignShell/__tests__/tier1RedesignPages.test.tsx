import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../../../shared/retirementSettings'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as PeriodModule from '../../../core/periodStore'

const mockApiGet = vi.fn()
const mockApiHouseholdGet = vi.fn()
const mockApiPost = vi.fn()
const mockApiPut = vi.fn()
const mockApiDelete = vi.fn()
const mockGetTags = vi.fn()
const mockGetTransactionYears = vi.fn()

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

import { answerTo } from '../../../components/lineForm/testing'
import { api } from '../../../core/api'
import { __forgetSharedReadForTest } from '../../../core/dataVersions'
import { BILLS_PATH } from '../../dashboardRedesign/dashboardBills'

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

import AnalyticsRedesign from '../../analyticsRedesign/AnalyticsRedesign'
import BudgetsRedesign from '../../budgetsRedesign/BudgetsRedesign'
import GoalsRedesign from '../../goalsRedesign/GoalsRedesign'
import RetirementRedesign from '../../retirementRedesign/RetirementRedesign'

let dispose: (() => void) | undefined

beforeEach(() => {
  // In December 2026, the month the pages below are opened on: only the month under way has a pace.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) })
  document.body.innerHTML = ''
  window.location.hash = ''
  mockApiGet.mockReset()
  mockApiHouseholdGet.mockReset()
  mockApiPost.mockReset()
  mockApiPut.mockReset()
  mockApiDelete.mockReset()
  mockGetTags.mockResolvedValue([{ id: 3, name: 'Household', color: '#6e9bff' }])
  mockGetTransactionYears.mockResolvedValue({ years: [2025, 2026] })
  vi.spyOn(api, 'getTags').mockImplementation(
    (...args: unknown[]) => mockGetTags(...args) as Promise<never>
  )
  // Budgets reads the bills through the answer it shares with the Activity bell (dashboardBills).
  __forgetSharedReadForTest(BILLS_PATH)
  vi.spyOn(api, 'getBills').mockResolvedValue([])
  vi.spyOn(api, 'getTransactionYears').mockImplementation(
    (...args: unknown[]) => mockGetTransactionYears(...args) as Promise<never>
  )
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('Tier-1 non-Dashboard redesigned pages', () => {
  it('renders AnalyticsRedesign KPI strip, Overview charts, Trends, and tokenized Cash Flow', async () => {
    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/stats/monthly')) {
        return [
          { month: '2026-01', income: 5400, expense: 3600 },
          { month: '2026-12', income: 5600, expense: 3400 },
        ]
      }
      if (url.includes('type=expense') && url.includes('category-trends')) {
        return {
          labels: ['Jan', 'Dec'],
          datasets: [
            { category: 'Housing', category_name: 'Housing', data: [1400, 1400] },
            { category: 'Groceries', category_name: 'Groceries', data: [600, 620] },
          ],
        }
      }
      if (url.startsWith('/api/analytics/cash-flow')) {
        return {
          income: 11000,
          expense: 4020,
          incomeCategories: [{ name: 'Salary', amount: 11000 }],
          expenseCategories: [
            { name: 'Housing', amount: 2800 },
            { name: 'Groceries', amount: 1220 },
          ],
        }
      }
      if (url.includes('daily-heatmap')) {
        return { dates: { '2026-12-01': 1400, '2026-12-10': 85 } }
      }
      return []
    })

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <AnalyticsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="analytics-kpi-strip"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-income-expense-chart"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-where-it-went"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-trends-year"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-monthly-income"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-monthly-expense"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-monthly-savings"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="analytics-monthly-month"]')).not.toBeNull()
    })

    // Switch to Trends tab
    ;(host.querySelector('[data-test-id="analytics-tab-trends"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="analytics-net-kept-card"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="analytics-quarters-table"]')).not.toBeNull()

    // Switch to Flow & heatmap tab
    ;(host.querySelector('[data-test-id="analytics-tab-flow"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="analytics-flow-svg"]')).not.toBeNull()
  })

  it('renders BudgetsRedesign with sticky period-bar, Budget Orbit, single warm touch, and Adherence tab', async () => {
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/budgets/zero-based/summary')) {
        return { income: 5460, total_budget: 2550, total_spent: 1896, remaining: 654 }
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
              category_name: 'Dining',
              category_color: '#f0a860',
              category_icon: null,
              amount: 350,
              allocated: 350,
              spent: 316,
              remaining_budget: 34,
              percent_used: 90,
              status: 'warning',
              can_allocate: true,
              is_budgeted: true,
              rollover_enabled: false,
            },
            {
              budget_id: 3,
              category_id: 12,
              category_name: 'Groceries',
              category_color: '#22c55e',
              category_icon: null,
              amount: 800,
              allocated: 800,
              spent: 380,
              remaining_budget: 420,
              percent_used: 48,
              status: 'ok',
              can_allocate: true,
              is_budgeted: true,
              rollover_enabled: true,
            },
          ],
        }
      }
      return null
    })
    mockApiHouseholdGet.mockResolvedValue([
      { month: '2026-11', adherence_pct: 89 },
      { month: '2026-12', adherence_pct: 74 },
    ])

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <BudgetsRedesign />, host)

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="budgets-page"] [data-test-id="period-bar"]')
      ).not.toBeNull()
      expect(host.querySelector('[data-test-id="budgets-orbit-chart"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="budget-allocations"]')).not.toBeNull()
    })

    // Strictly one warm touch on Dining only, and no duplicate view-only-banner (App renders it).
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)
    expect(host.querySelectorAll('[data-test-id="view-only-banner"]').length).toBe(0)

    // Inline budget limit editing keeps the same input DOM node on keystrokes and saves on blur.
    mockApiPost.mockResolvedValue({ ok: true })
    const housingInput = host.querySelector(
      'input[aria-label="Housing monthly budget limit"]'
    ) as HTMLInputElement
    expect(housingInput).not.toBeNull()
    housingInput.value = '1550'
    housingInput.dispatchEvent(new Event('input', { bubbles: true }))
    expect(host.querySelector('input[aria-label="Housing monthly budget limit"]')).toBe(
      housingInput
    )
    housingInput.dispatchEvent(new Event('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/api/budgets/allocate?month=2026-12',
        expect.objectContaining({ category_id: 10, amount: 1550 }),
        // The row's own profile: this answer names none, so the active profile's.
        { profileId: null }
      )
    })

    // Switch to Adherence & forecast tab
    ;(host.querySelector('[data-test-id="budgets-tab-adherence"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="budgets-adherence-chart"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="budgets-forecast"]')).not.toBeNull()
  })

  it('renders RetirementRedesign sliders, SVG projection toggles, and full-width goals row', async () => {
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/retirement/settings')) {
        return {
          settings: {
            ...DEFAULT_SETTINGS,
            netWorth: 171638,
            monthlyContribution: 1650,
            annualReturnPct: 7,
            safeWithdrawalRatePct: 4,
            birthMonth: '1992-06',
            lifeExpectancyAge: 65,
            lifestyles: [
              { id: 'ess', label: 'Essential', monthlySpendToday: 2400 },
              { id: 'comf', label: 'Comfortable', monthlySpendToday: 3600 },
            ],
          },
          filled: [],
          missing: [],
          startMonth: '2026-12',
        }
      }
      return {
        goals: [
          {
            id: 1,
            name: 'Early retirement pot',
            target_amount: 720000,
            current_amount: 127184,
            monthly_contribution: 1188,
            expected_return_rate: 7,
            retirement_age: 48,
            current_age: 34,
            deadline: '2040-06-30',
            profile_id: 1,
          },
        ],
      }
    })

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <RetirementRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="retirement-header"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="retirement-chart-frame"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="retirement-goals-grid"]')).not.toBeNull()
    })

    // Worker deadline column is preserved when editing a goal, and no duplicate view-only-banner.
    expect(host.querySelectorAll('[data-test-id="view-only-banner"]').length).toBe(0)
    host
      .querySelector<HTMLButtonElement>('button[aria-label*="Edit Early retirement pot"]')!
      .click()
    const dialog = document.querySelector('[data-test-id="retirement-modal"]')!
    expect(answerTo(dialog, 'Target date')).toBe('2040-06-30')
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click()
    expect(document.querySelector('[data-test-id="retirement-modal"]')).toBeNull()

    // Toggle Advanced mode reveals net worth & inflation fields
    ;(host.querySelector('[data-test-id="retirement-mode-advanced"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="retirement-input-networth"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="retirement-input-inflation"]')).not.toBeNull()
  })

  it('renders GoalsRedesign glow-free rings, filter pills, single warm deadline, and projections', async () => {
    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/savings-goals')) {
        return [
          {
            id: 1,
            name: 'Emergency fund',
            target_amount: 18000,
            current_amount: 18000,
            monthly_contribution: 0,
            target_date: null,
            profile_id: 1,
            created_at: '2026-01-01',
          },
          {
            id: 2,
            name: 'Home down payment',
            target_amount: 38000,
            current_amount: 20850,
            monthly_contribution: 1100,
            deadline: '2028-04-30',
            profile_id: 1,
            created_at: '2026-01-01',
          },
          {
            id: 3,
            name: 'Tax reserve',
            target_amount: 6000,
            current_amount: 3000,
            monthly_contribution: 350,
            deadline: '2027-01-31',
            profile_id: 1,
            created_at: '2026-01-01',
          },
        ]
      }
      return [{ id: 4, name: 'Savings', color: '#22c55e', type: 'expense' }]
    })

    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <GoalsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="goals-header"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="goal-card"]').length).toBe(3)
      expect(host.querySelector('[data-test-id="goals-projections-chart"]')).not.toBeNull()
    })

    // Zero SVG <defs> gradient ID collisions; strictly one warm deadline flag (Tax reserve)
    // normalized from Worker's `deadline` column; no duplicate view-only-banner.
    expect(host.querySelectorAll('defs').length).toBe(0)
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)
    expect(host.querySelectorAll('[data-test-id="view-only-banner"]').length).toBe(0)

    // Filter Reached -> 1 card
    ;(host.querySelector('[data-test-id="goals-filter-reached"]') as HTMLButtonElement).click()
    expect(host.querySelectorAll('[data-test-id="goal-card"]').length).toBe(1)

    // Filter Active -> 2 cards + open inline contribute form
    ;(host.querySelector('[data-test-id="goals-filter-active"]') as HTMLButtonElement).click()
    expect(host.querySelectorAll('[data-test-id="goal-card"]').length).toBe(2)
    ;(host.querySelector('[data-test-id="goal-contribute-btn"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="goal-contribute-form"]')).not.toBeNull()
  })
})
