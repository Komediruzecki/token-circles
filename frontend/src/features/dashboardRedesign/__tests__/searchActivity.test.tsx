import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildTransactionFilterHash,
  parseTransactionFilterHash,
} from '../../../../../shared/transactionFilterUrl'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockUnlocks = vi.fn(() => [
  { id: 'first-entry' as const, earnedOn: '2026-06-10', unlockedAt: '2026-06-10T10:00:00Z' },
  { id: 'five-years' as const, earnedOn: '2026-12-12', unlockedAt: '2026-12-12T10:00:00Z' },
])
const mockTotalsOnly = vi.fn(() => false)
const mockApiHouseholdGet = vi.fn()

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return {
    ...actual,
    unlocks: () => mockUnlocks(),
    snapshot: () => null,
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    activeIsTotalsOnly: () => mockTotalsOnly(),
  }
})

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
  }
})

import { api } from '../../../core/api'
import { localToday } from '../../../utils/period'
import ActivityPanel from '../ActivityPanel'
import { getUnreadActivityCount, resetActivityStore } from '../activityStore'
import SearchPanel from '../SearchPanel'

let dispose: (() => void) | undefined

/**
 * How long a wait gives a panel to load. Its reads are mocked and answer at once, but the first
 * draw in a file costs CPU that a full suite's load stretched past vi.waitFor's 1 s default, and
 * the wait gave up with the panel still loading. A wait ends as soon as the panel is there, so a
 * long limit costs a passing run nothing.
 */
const LOADED = { timeout: 10_000 }
// Room for those waits inside a test.
vi.setConfig({ testTimeout: 20_000 })

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

const todayIso = localToday()

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  resetActivityStore()
  mockTotalsOnly.mockReturnValue(false)
  mockApiHouseholdGet.mockReset()
  mockApiHouseholdGet.mockResolvedValue({
    alerts: [
      {
        categoryId: 7,
        categoryName: 'Dining',
        budgetAmount: 250,
        spent: 230,
        remaining: 20,
        percentage: 92,
        status: 'warning',
      },
    ],
  })
  vi.spyOn(api, 'getBills').mockResolvedValue([
    {
      id: 10,
      name: 'Electricity Bill',
      amount: 42.8,
      due_date: addDaysIso(todayIso, 1),
      next_due_date: addDaysIso(todayIso, 1),
      category_id: 2,
      recurring: true,
      frequency: 'monthly',
      type: 'bill',
      is_active: true,
      last_paid_date: null,
      profile_id: 1,
    },
    {
      id: 11,
      name: 'Spotify',
      amount: 11.99,
      due_date: addDaysIso(todayIso, 2),
      next_due_date: addDaysIso(todayIso, 2),
      category_id: 3,
      recurring: true,
      frequency: 'monthly',
      type: 'subscription',
      is_active: true,
      last_paid_date: null,
      profile_id: 1,
    },
  ] as never)
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([
    { id: 99, source: 'bank-dec.csv', imported: 14, created_at: `${todayIso}T09:15:00Z` } as never,
  ])
  vi.spyOn(api, 'getTransactions').mockResolvedValue([
    {
      id: 501,
      description: 'Gradska Tržnica',
      amount: 68.2,
      type: 'expense',
      date: todayIso,
      category_id: 4,
      category_name: 'Groceries',
      beneficiary: 'Tržnica',
      payor: '',
      notes: 'Weekly produce',
      currency: 'EUR',
      amount_local: 68.2,
      exchange_rate: 1,
      created_at: `${todayIso}T10:00:00Z`,
      updated_at: `${todayIso}T10:00:00Z`,
      profile_id: 1,
    },
  ] as never)
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
  vi.spyOn(api, 'getLoans').mockResolvedValue([
    {
      id: 30,
      name: 'Home Mortgage',
      principal: 250000,
      interest_rate: 3.5,
      current_rate: 4.9,
      remaining_balance: 172000,
      start_date: '2021-03-01',
      term_months: 240,
      created_at: '2021-03-01T00:00:00Z',
      profile_id: 1,
    },
  ] as never)
  vi.spyOn(api, 'getAccounts').mockResolvedValue([
    {
      id: 40,
      name: 'Checking Account',
      type: 'checking',
      currency: 'EUR',
      balance: 3600,
      profile_id: 1,
    },
  ] as never)
  vi.spyOn(api, 'getGoals').mockResolvedValue([
    {
      id: 50,
      name: 'Emergency Fund',
      target_amount: 30000,
      current_amount: 18000,
      notes: '6 months cushion',
    },
  ] as never)
  vi.spyOn(api, 'getCategories').mockResolvedValue([{ id: 4, name: 'Groceries' }] as never)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('ActivityPanel (PR 8)', () => {
  it('keeps earned badges until explicitly removed, marks all read without removing badges, and limits warm dot to one', async () => {
    const onSelectFocus = vi.fn()
    const onClose = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <ActivityPanel onSelectFocus={onSelectFocus} onClose={onClose} today={todayIso} />,
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="activity-section-bills"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="activity-section-system"]')).not.toBeNull()
    }, LOADED)

    // Kept section shows earned badges permanently; only one warm dot across two bills due within 3 days.
    expect(host.querySelector('[data-test-id="activity-item-badge:five-years"]')).not.toBeNull()
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)
    expect(host.textContent).toContain('Dining is at 92% of budget')
    expect(host.textContent).toContain('Import finished: 14 entries added')

    // Mark all read clears unread count WITHOUT removing Kept badges.
    expect(getUnreadActivityCount(todayIso)).toBeGreaterThan(0)
    ;(host.querySelector('[data-test-id="activity-mark-all-read"]') as HTMLButtonElement).click()
    expect(getUnreadActivityCount(todayIso)).toBe(0)
    expect(host.querySelector('[data-test-id="activity-item-badge:five-years"]')).not.toBeNull()

    // Explicit removal persists and exposes Restore removed.
    ;(
      host.querySelector('[data-test-id="activity-dismiss-badge:five-years"]') as HTMLButtonElement
    ).click()
    expect(host.querySelector('[data-test-id="activity-item-badge:five-years"]')).toBeNull()
    const restoreBtn = host.querySelector(
      '[data-test-id="activity-restore-badges"]'
    ) as HTMLButtonElement
    expect(restoreBtn).not.toBeNull()
    restoreBtn.click()
    expect(host.querySelector('[data-test-id="activity-item-badge:five-years"]')).not.toBeNull()

    // Filter tabs narrow cleanly.
    ;(host.querySelector('[data-test-id="activity-filter-bills"]') as HTMLButtonElement).click()
    expect(host.querySelector('[data-test-id="activity-section-kept"]')).toBeNull()
    expect(host.querySelector('[data-test-id="activity-section-bills"]')).not.toBeNull()

    // Clicking View badge switches Dashboard focus to progress.
    ;(host.querySelector('[data-test-id="activity-filter-badges"]') as HTMLButtonElement).click()
    ;(
      host.querySelector('[data-test-id="activity-open-badge:five-years"]') as HTMLButtonElement
    ).click()
    expect(onSelectFocus).toHaveBeenCalledWith('progress')
    expect(onClose).toHaveBeenCalledTimes(1)

    const text = (host.textContent ?? '').toLowerCase()
    expect(text).not.toMatch(/\bpoints?\b/)
    expect(text).not.toMatch(/\blevels?\b/)
  })
})

describe('SearchPanel (PR 8)', () => {
  it('fuzzy-searches accented transactions, typos in bills, loans, accounts, goals, and deep-links with q=', async () => {
    const onSelectFocus = vi.fn()
    const onClose = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => <SearchPanel focus="overview" onSelectFocus={onSelectFocus} onClose={onClose} />,
      host
    )

    const input = host.querySelector('[data-test-id="dashboard-search-input"]') as HTMLInputElement
    expect(input).not.toBeNull()

    // Wait for hydration
    await vi.waitFor(() => {
      input.value = 'trznica'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      expect(host.querySelector('[data-test-id="search-result-tx:501"]')).not.toBeNull()
    }, LOADED)

    // Typo tolerance finds Electricity Bill.
    input.value = 'elctricity'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(host.querySelector('[data-test-id="search-result-bill:10"]')).not.toBeNull()

    // Scope chip narrows to Loans only.
    ;(host.querySelector('[data-test-id="search-scope-loans"]') as HTMLButtonElement).click()
    input.value = 'mortgage'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const loanRow = host.querySelector('[data-test-id="search-result-loan:30"]')
    expect(loanRow).not.toBeNull()
    // Where the loan stands today: it named the first rate and the amount once borrowed.
    expect(loanRow?.textContent).toContain('Loan at 4.9%')
    expect(loanRow?.textContent).toContain('172,000')
    expect(loanRow?.textContent).not.toMatch(/3\.5%|250,000/)
    expect(host.querySelector('[data-test-id="search-result-bill:10"]')).toBeNull()

    // Switch back to Transactions and jump via Enter -> deep-links with ?q=
    ;(host.querySelector('[data-test-id="search-scope-transactions"]') as HTMLButtonElement).click()
    input.value = 'trznica'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(window.location.hash).toContain('#transactions?')
    expect(parseTransactionFilterHash(window.location.hash)?.search).toBe('Gradska Tržnica')
    expect(onClose).toHaveBeenCalledTimes(1)

    // Round-trip helper check for transactionFilterUrl q= param.
    const built = buildTransactionFilterHash({ search: 'Electricity', period: 'all' })
    expect(built).toBe('#transactions?period=all&q=Electricity')
    expect(parseTransactionFilterHash(built)).toEqual({ period: 'all', search: 'Electricity' })
  })

  it('hides private records when household totals-only mode is active', () => {
    mockTotalsOnly.mockReturnValue(true)
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <SearchPanel focus="overview" onSelectFocus={() => undefined} onClose={() => undefined} />
      ),
      host
    )

    const input = host.querySelector('[data-test-id="dashboard-search-input"]') as HTMLInputElement
    input.value = 'trznica'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(host.querySelector('[data-test-id="search-result-tx:501"]')).toBeNull()

    // Badges remain searchable in totals-only mode.
    input.value = 'five years'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(host.querySelector('[data-test-id="search-result-badge:five-years"]')).not.toBeNull()
  })
})
