import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { setPeriod } from '../../../core/periodStore'
import { monthPeriod } from '../../../utils/period'
import {
  accountFlowLabel,
  computePeriodMetrics,
  countSecondaryFilters,
  dayGroupLabel,
  dayGroupNetLabel,
  filterTransactionsList,
  formatSignedMoney,
  groupTransactionsByDate,
} from '../transactionGrouping'
import TransactionsRedesign from '../TransactionsRedesign'
import type { Category, Transaction } from '../../../types/models'

const makeTx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 1,
  description: 'Nordic Market Groceries',
  amount: 64.2,
  date: '2026-12-14',
  beneficiary: 'Nordic Market',
  payor: '',
  category_id: 10,
  category_name: 'Groceries',
  category_color: '#2fb886',
  currency: 'EUR',
  amount_local: null,
  exchange_rate: 1,
  type: 'expense',
  notes: '',
  created_at: '2026-12-14T10:00:00Z',
  updated_at: '2026-12-14T10:00:00Z',
  profile_id: 1,
  account_id: 1,
  transfer_account_id: null,
  reconciled: false,
  means_of_payment: 'Main Checking',
  tags: [],
  receipt_id: null,
  ...overrides,
})

describe('transactionGrouping pure helpers', () => {
  beforeEach(() => {
    localStorage.setItem('localCurrency', 'EUR')
  })

  it('formats Today, Yesterday, same-year, and prior-year day labels via shared dateFormat', () => {
    expect(dayGroupLabel('2026-12-14', '2026-12-14')).toBe('Today · 14 Dec')
    expect(dayGroupLabel('2026-12-13', '2026-12-14')).toBe('Yesterday · 13 Dec')
    expect(dayGroupLabel('2026-12-10', '2026-12-14')).toBe('10 Dec')
    expect(dayGroupLabel('2025-11-04', '2026-12-14')).toBe('4 Nov 2025')
    expect(dayGroupLabel('', '2026-12-14')).toBe('Undated')
  })

  it('groups transactions by day and computes daily net excluding transfers', () => {
    const txs = [
      makeTx({ id: 1, date: '2026-12-14', type: 'expense', amount: 64.2 }),
      makeTx({ id: 2, date: '2026-12-14', type: 'expense', amount: 15.8 }),
      makeTx({ id: 3, date: '2026-12-13', type: 'income', amount: 2180 }),
      makeTx({ id: 4, date: '2026-12-13', type: 'expense', amount: 40 }),
      makeTx({
        id: 5,
        date: '2026-12-12',
        type: 'transfer',
        amount: 500,
        category_id: null,
        category_name: null,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]

    const groups = groupTransactionsByDate(txs, '2026-12-14')
    expect(groups).toHaveLength(3)
    expect(groups[0]!.label).toBe('Today · 14 Dec')
    expect(groups[0]!.dailyNet).toBeCloseTo(-80, 2)
    expect(groups[1]!.label).toBe('Yesterday · 13 Dec')
    expect(groups[1]!.dailyNet).toBeCloseTo(2140, 2)
    expect(groups[2]!.label).toBe('12 Dec')
    expect(groups[2]!.hasIncomeOrExpense).toBe(false)
    expect(groups[2]!.dailyNet).toBe(0)
    expect(dayGroupNetLabel(groups[2]!, 'EUR')).toBe('1 transfer')
    expect(formatSignedMoney(-80, 'EUR')).toContain('80')
    expect(formatSignedMoney(-80, 'EUR').startsWith('-')).toBe(true)
    expect(formatSignedMoney(2140, 'EUR').startsWith('+')).toBe(true)
  })

  it('computes period KPI metrics and flat proportion shares in base currency', () => {
    const txs = [
      makeTx({ id: 1, type: 'income', amount: 3000 }),
      makeTx({ id: 2, type: 'expense', amount: 1000 }),
      makeTx({ id: 3, type: 'transfer', amount: 500 }),
    ]
    const metrics = computePeriodMetrics(txs)
    expect(metrics.income).toBe(3000)
    expect(metrics.expenses).toBe(1000)
    expect(metrics.net).toBe(2000)
    expect(metrics.count).toBe(3)
    expect(metrics.incomeSharePct).toBe(75)
    expect(metrics.expenseSharePct).toBe(25)
    expect(metrics.savingsRatePct).toBeCloseTo(66.7, 1)

    const empty = computePeriodMetrics([])
    expect(empty.incomeSharePct).toBe(0)
    expect(empty.expenseSharePct).toBe(0)
    expect(empty.savingsRatePct).toBeNull()
  })

  it('filters by type, uncategorized, account (both legs of transfer), search, and reconciled', () => {
    const accountsById = new Map<number, string>([
      [1, 'Main Checking'],
      [2, 'Reserve Savings'],
    ])
    const categories: Category[] = [
      {
        id: 10,
        name: 'Groceries',
        type: 'expense',
        color: '#2fb886',
        icon: 'shopping-cart',
        profile_id: 1,
      } as Category,
    ]
    const txs = [
      makeTx({
        id: 1,
        description: 'Market Run',
        category_id: 10,
        account_id: 1,
        reconciled: true,
      }),
      makeTx({
        id: 2,
        description: 'Unknown Charge',
        category_id: null,
        category_name: null,
        account_id: 1,
        notes: 'Airport kiosk',
      }),
      makeTx({
        id: 3,
        description: 'Savings Move',
        type: 'transfer',
        category_id: null,
        category_name: null,
        account_id: 1,
        transfer_account_id: 2,
      }),
    ]

    expect(accountFlowLabel(txs[2]!, accountsById)).toBe('Main Checking to Reserve Savings')

    // Account filter matches destination leg of transfer too
    const destOnly = filterTransactionsList({
      transactions: txs,
      categories,
      accountsById,
      filterType: 'all',
      uncategorisedOnly: false,
      isUncategorised: (t) => t.type !== 'transfer' && t.category_id === null,
      periodRange: null,
      searchTerm: '',
      selectedCategories: [],
      selectedAccountIds: [2],
      selectedTags: [],
      showReconciled: true,
      traceExcludeExcluded: false,
      traceNetTransfers: false,
      householdProfileIds: [1],
      sortField: 'date',
      sortOrder: 'desc',
    })
    expect(destOnly.map((t) => t.id)).toEqual([3])

    // Uncategorized filter skips transfers and includes null-category expenses
    const uncat = filterTransactionsList({
      transactions: txs,
      categories,
      accountsById,
      filterType: 'all',
      uncategorisedOnly: true,
      isUncategorised: (t) => t.type !== 'transfer' && t.category_id === null,
      periodRange: null,
      searchTerm: '',
      selectedCategories: [],
      selectedAccountIds: [],
      selectedTags: [],
      showReconciled: true,
      traceExcludeExcluded: false,
      traceNetTransfers: false,
      householdProfileIds: [1],
      sortField: 'date',
      sortOrder: 'desc',
    })
    expect(uncat.map((t) => t.id)).toEqual([2])

    // Search matches notes and hides reconciled when showReconciled=false
    const searched = filterTransactionsList({
      transactions: txs,
      categories,
      accountsById,
      filterType: 'all',
      uncategorisedOnly: false,
      isUncategorised: () => false,
      periodRange: null,
      searchTerm: 'kiosk',
      selectedCategories: [],
      selectedAccountIds: [],
      selectedTags: [],
      showReconciled: false,
      traceExcludeExcluded: false,
      traceNetTransfers: false,
      householdProfileIds: [1],
      sortField: 'date',
      sortOrder: 'desc',
    })
    expect(searched.map((t) => t.id)).toEqual([2])

    expect(
      countSecondaryFilters({
        selectedCategories: [10],
        selectedAccountIds: [],
        selectedTags: [1],
        showReconciled: false,
      })
    ).toBe(3)
  })
})

describe('TransactionsRedesign component integration', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('localCurrency', 'EUR')
    __resetDataVersionsForTest()
    setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
    setPeriod(monthPeriod(2026, 11))
    setPage('transactions')
    window.history.replaceState(null, '', '#transactions')
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    host = document.createElement('div')
    document.body.append(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    window.history.replaceState(null, '', '#transactions')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('renders KPI strip, single warm touch on uncategorized pill, and opens TransactionDetailDrawer on row click', async () => {
    vi.spyOn(api, 'getTransactions').mockResolvedValue([
      makeTx({
        id: 101,
        description: 'Harbor Market',
        amount: 64.2,
        date: '2026-12-14',
        category_id: 10,
        category_name: 'Groceries',
      }),
      makeTx({
        id: 102,
        description: 'Mystery POS',
        amount: 18.5,
        date: '2026-12-14',
        category_id: null,
        category_name: null,
      }),
      makeTx({
        id: 103,
        description: 'Partner Entry',
        amount: 40,
        date: '2026-12-13',
        profile_id: 2,
        category_id: 10,
        category_name: 'Groceries',
      }),
    ])
    vi.spyOn(api, 'getCategories').mockResolvedValue([
      {
        id: 10,
        name: 'Groceries',
        type: 'expense',
        color: '#2fb886',
        icon: 'shopping-cart',
        profile_id: 1,
      } as never,
    ])
    vi.spyOn(api, 'getAccounts').mockResolvedValue([
      {
        id: 1,
        name: 'Main Checking',
        type: 'giro',
        balance: 4200,
        currency: 'EUR',
        profile_id: 1,
      } as never,
    ])
    vi.spyOn(api, 'getTags').mockResolvedValue([])
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="transactions-row"]').length).toBe(3)
    })

    // Strictly one warm touch across the entire view
    expect(host.querySelectorAll('[data-warm-touch="true"]').length).toBe(1)
    expect(host.querySelector('[data-test-id="tx-filter-uncategorised"]')?.textContent).toContain(
      '1 uncategorized'
    )

    // Clicking the Harbor Market row opens TransactionDetailDrawer with editable fields
    const harborRow = Array.from(
      host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')
    ).find((r) => r.textContent?.includes('Harbor Market'))
    expect(harborRow).toBeDefined()
    harborRow!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-detail-drawer"]')).not.toBeNull()
    })
    const descInput = host.querySelector<HTMLInputElement>('[data-test-id="tx-description"]')
    expect(descInput?.value).toBe('Harbor Market')
    expect(descInput?.disabled).toBe(false)

    // Close drawer, then open foreign-profile row -> opens in read-only inspect mode
    ;(host.querySelector('[data-test-id="tx-drawer-close"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-detail-drawer"]')).toBeNull()
    })
    const rows = host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row"]')
    rows[2]!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-readonly-notice"]')).not.toBeNull()
    })
    expect(host.querySelector<HTMLInputElement>('[data-test-id="tx-description"]')?.disabled).toBe(
      true
    )
    expect(host.querySelector('[data-test-id="tx-save-btn"]')).toBeNull()
  })

  it('shows TransactionsDidNotLoad on first read failure and recovers on Try again', async () => {
    const readSpy = vi
      .spyOn(api, 'getTransactions')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([makeTx({ id: 201, description: 'Recovered Row' })])
    vi.spyOn(api, 'getCategories').mockResolvedValue([])
    vi.spyOn(api, 'getAccounts').mockResolvedValue([])
    vi.spyOn(api, 'getTags').mockResolvedValue([])
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-load-failed"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="transactions-empty"]')).toBeNull()

    const retryBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="transactions-load-failed"] button'
    )!
    retryBtn.click()

    await vi.waitFor(() => {
      expect(readSpy).toHaveBeenCalledTimes(2)
      expect(host.querySelector('[data-test-id="transactions-load-failed"]')).toBeNull()
      expect(host.querySelectorAll('[data-test-id="transactions-row"]').length).toBe(1)
    })
  })

  it('applies URL hash accountId filter cleanly and shows a removable chip', async () => {
    window.history.replaceState(null, '', '#transactions?accountId=2')
    vi.spyOn(api, 'getTransactions').mockResolvedValue([
      makeTx({ id: 301, description: 'Checking Coffee', account_id: 1 }),
      makeTx({ id: 302, description: 'Savings Deposit', type: 'income', account_id: 2 }),
    ])
    vi.spyOn(api, 'getCategories').mockResolvedValue([])
    vi.spyOn(api, 'getAccounts').mockResolvedValue([
      {
        id: 1,
        name: 'Main Checking',
        type: 'giro',
        balance: 1200,
        currency: 'EUR',
        profile_id: 1,
      } as never,
      {
        id: 2,
        name: 'Reserve Savings',
        type: 'savings',
        balance: 8500,
        currency: 'EUR',
        profile_id: 1,
      } as never,
    ])
    vi.spyOn(api, 'getTags').mockResolvedValue([])
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="active-chip-acc-2"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="transactions-row"]').length).toBe(1)
    })
    const tableText = host.querySelector('[data-test-id="transactions-table"]')?.textContent ?? ''
    expect(tableText).toContain('Savings Deposit')
    expect(tableText).not.toContain('Checking Coffee')
  })

  it('uses type="text" search inputs and non-button mobile row containers with an inner title button', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width: 768px'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }))
    vi.spyOn(api, 'getTransactions').mockResolvedValue([
      makeTx({ id: 401, description: 'Corner Market', amount: 12.4, date: '2026-12-14' }),
    ])
    vi.spyOn(api, 'getCategories').mockResolvedValue([])
    vi.spyOn(api, 'getAccounts').mockResolvedValue([
      {
        id: 1,
        name: 'Main Checking',
        type: 'giro',
        balance: 900,
        currency: 'EUR',
        profile_id: 1,
      } as never,
    ])
    vi.spyOn(api, 'getTags').mockResolvedValue([])
    vi.spyOn(api, 'getRecurring').mockResolvedValue([])

    dispose = render(() => <TransactionsRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-mobile-list"]')).not.toBeNull()
    })

    // Desktop search input uses type="text" (ARIA role textbox)
    const desktopSearch = host.querySelector<HTMLInputElement>(
      '[data-test-id="transactions-search-input"]'
    )
    expect(desktopSearch?.type).toBe('text')

    // Mobile search toggle reveals a type="text" input
    ;(
      host.querySelector('[data-test-id="transactions-mobile-search-toggle"]') as HTMLButtonElement
    ).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="transactions-mobile-search-input"]')).not.toBeNull()
    })
    expect(
      host.querySelector<HTMLInputElement>('[data-test-id="transactions-mobile-search-input"]')
        ?.type
    ).toBe('text')

    // Outer mobile row is a clickable div; only the left title is a semantic button
    const row = host.querySelector<HTMLElement>('[data-test-id="transactions-row"]')!
    expect(row.tagName).toBe('DIV')
    const titleBtn = row.querySelector<HTMLElement>(
      '[data-test-id="transactions-cell-description"]'
    )!
    expect(titleBtn.tagName).toBe('BUTTON')
    const amountEl = row.querySelector<HTMLElement>('[data-test-id="transactions-cell-amount"]')!
    expect(amountEl.closest('button')).toBeNull()

    // Clicking the title button opens TransactionDetailDrawer
    titleBtn.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="tx-detail-drawer"]')).not.toBeNull()
    })
  })
})
