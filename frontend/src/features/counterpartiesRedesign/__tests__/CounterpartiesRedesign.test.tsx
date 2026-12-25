import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'
import type { Category, Transaction } from '../../../types/models'

const mockReadOnly = vi.hoisted(() => ({ value: false }))
const mockGetTransactions = vi.fn()
const mockGetCategories = vi.fn()
const mockGetAccounts = vi.fn()
const mockGetSettings = vi.fn()
const mockUpdateSetting = vi.fn()

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    showToast: vi.fn(),
  }
})

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    refetchOnActive: (_page: string, _track: () => void, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    activeIsReadOnly: () => mockReadOnly.value,
  }
})

import { api, showToast } from '../../../core/api'
import { ImportDataEntry } from '../../import/ImportDataEntry'
import { createImportFlow } from '../../import/importFlow'
import CounterpartiesRedesign from '../CounterpartiesRedesign'

/**
 * How long a wait gives the page. Its reads are mocked and answer at once, but its first draw in a
 * file costs about half a second of CPU (360 to 570 ms measured alone, a later one 50 ms): under a
 * full suite's load that passed vi.waitFor's 1 s default, and the wait gave up with the page still
 * drawing. A wait ends as soon as the page is there, so a long limit costs a passing run nothing.
 */
const LOADED = { timeout: 10_000 }
// Room for those waits inside a test.
vi.setConfig({ testTimeout: 20_000 })

const todayIso = () => {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const daysAgoIso = (days: number) => {
  const d = new Date()
  d.setDate(d.getDate() - days)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const MOCK_CATEGORIES: Category[] = [
  {
    id: 1,
    name: 'Salary',
    color: '#22c55e',
    icon: 'wallet',
    type: 'income',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    kind: null,
    essential: null,
    created_at: '2026-01-01T00:00:00.000Z',
    profile_id: 1,
  },
  {
    id: 2,
    name: 'Housing',
    color: '#6366f1',
    icon: 'home',
    type: 'expense',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    kind: 'housing',
    essential: true,
    created_at: '2026-01-01T00:00:00.000Z',
    profile_id: 1,
  },
  {
    id: 3,
    name: 'Groceries',
    color: '#f59e0b',
    icon: 'cart',
    type: 'expense',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    kind: 'groceries',
    essential: true,
    created_at: '2026-01-01T00:00:00.000Z',
    profile_id: 1,
  },
  {
    id: 4,
    name: 'Eating out',
    color: '#14b8a6',
    icon: 'coffee',
    type: 'expense',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    kind: 'eating_out',
    essential: false,
    created_at: '2026-01-01T00:00:00.000Z',
    profile_id: 1,
  },
]

function buildFixtureTransactions(): Transaction[] {
  const recent1 = daysAgoIso(2)
  const recent2 = daysAgoIso(5)
  const recent3 = daysAgoIso(10)
  return [
    {
      id: 101,
      description: 'Train tickets split',
      amount: 140,
      date: recent1,
      beneficiary: '',
      payor: 'Helena Kovac',
      category_id: 1,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'income',
      notes: '',
      created_at: `${recent1}T00:00:00.000Z`,
      updated_at: `${recent1}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
      transfer_role: 'reimbursement',
    },
    {
      id: 102,
      description: 'Dinner bill covered',
      amount: 85,
      date: recent2,
      beneficiary: 'Helena Kovac',
      payor: '',
      category_id: 4,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      created_at: `${recent2}T00:00:00.000Z`,
      updated_at: `${recent2}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
    {
      id: 103,
      description: 'Monthly salary',
      amount: 3800,
      date: recent2,
      beneficiary: '',
      payor: 'Nordic Cloud GmbH',
      category_id: 1,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'income',
      notes: '',
      created_at: `${recent2}T00:00:00.000Z`,
      updated_at: `${recent2}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
    {
      id: 104,
      description: 'Monthly rent',
      amount: 1200,
      date: recent2,
      beneficiary: 'Alpen Apartments',
      payor: '',
      category_id: 2,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      created_at: `${recent2}T00:00:00.000Z`,
      updated_at: `${recent2}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
    {
      id: 105,
      description: 'Weekly groceries',
      amount: 86.4,
      date: recent3,
      beneficiary: 'FreshMart Market',
      payor: '',
      category_id: 3,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      created_at: `${recent3}T00:00:00.000Z`,
      updated_at: `${recent3}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
    {
      id: 106,
      description: 'POS Bakery',
      amount: 6.4,
      date: recent1,
      beneficiary: 'Corner Bakery 04',
      payor: '',
      category_id: 4,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      created_at: `${recent1}T00:00:00.000Z`,
      updated_at: `${recent1}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
    {
      id: 107,
      description: 'Unnamed Coffee Swipe',
      amount: 4.2,
      date: todayIso(),
      beneficiary: '',
      payor: '',
      category_id: 4,
      currency: 'EUR',
      amount_local: null,
      exchange_rate: 1,
      type: 'expense',
      notes: '',
      created_at: `${todayIso()}T00:00:00.000Z`,
      updated_at: `${todayIso()}T00:00:00.000Z`,
      profile_id: 1,
      account_id: 10,
    },
  ]
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  mockReadOnly.value = false

  mockGetTransactions.mockReset()
  mockGetCategories.mockReset()
  mockGetAccounts.mockReset()
  mockGetSettings.mockReset()
  mockUpdateSetting.mockReset()

  mockGetTransactions.mockResolvedValue(buildFixtureTransactions())
  mockGetCategories.mockResolvedValue(MOCK_CATEGORIES)
  mockGetAccounts.mockResolvedValue([
    {
      id: 10,
      name: 'Main Checking',
      type: 'giro',
      balance: 4500,
      currency: 'EUR',
      profile_id: 1,
    },
  ])
  mockGetSettings.mockResolvedValue({})
  mockUpdateSetting.mockResolvedValue(undefined)

  vi.spyOn(api, 'getTransactions').mockImplementation(
    (...args: unknown[]) => mockGetTransactions(...args) as Promise<never>
  )
  vi.spyOn(api, 'getCategories').mockImplementation(
    (...args: unknown[]) => mockGetCategories(...args) as Promise<never>
  )
  vi.spyOn(api, 'getAccounts').mockImplementation(
    (...args: unknown[]) => mockGetAccounts(...args) as Promise<never>
  )
  vi.spyOn(api, 'getSettings').mockImplementation(
    (...args: unknown[]) => mockGetSettings(...args) as Promise<never>
  )
  vi.spyOn(api, 'updateSetting').mockImplementation(
    (...args: unknown[]) => mockUpdateSetting(...args) as Promise<never>
  )

  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.restoreAllMocks()
})

describe('CounterpartiesRedesign', () => {
  it('renders accurate directional cash-flow KPIs, collapses shops on Overview, and filters small one-offs on Shops', async () => {
    dispose = render(() => <CounterpartiesRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-kpi-strip"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="flow-meridian"]')).not.toBeNull()
    }, LOADED)

    // Directional cash-flow labels; no misleading "We Owe" / "Owed to Us" debt copy
    expect(host.textContent).toContain('Two-way net')
    expect(host.textContent).toContain('Received')
    expect(host.textContent).toContain('Paid out')
    expect(host.textContent).toContain('Tracked entities')
    expect(host.textContent).not.toContain('We Owe')
    expect(host.textContent).not.toContain('Owed to Us')

    // Unnamed transaction description does NOT leak into Counterparties
    expect(host.textContent).not.toContain('Unnamed Coffee Swipe')

    // Overview shows People & orgs rows + collapsed Shops summary bar
    expect(host.querySelector('[data-test-id="cp-group-people"]')?.textContent).toContain(
      'Helena Kovac'
    )
    expect(host.querySelector('[data-test-id="cp-group-orgs"]')?.textContent).toContain(
      'Nordic Cloud GmbH'
    )
    expect(host.querySelector('[data-test-id="cp-shops-summary"]')?.textContent).toContain(
      '2 merchants'
    )

    // Rows use clickable outer <div> + left-anchored <button> title; search uses type="text"
    const row = host.querySelector<HTMLElement>('[data-test-id="cp-row"]')!
    expect(row.tagName).toBe('DIV')
    expect(row.querySelector<HTMLElement>('[data-test-id="cp-row-name"]')?.tagName).toBe('BUTTON')
    const searchInput = host.querySelector<HTMLInputElement>('[data-test-id="cp-search-input"]')!
    expect(searchInput.type).toBe('text')

    // Clicking "View shops" switches to Shops tab with Hide small (< €25) ON by default
    ;(host.querySelector('[data-test-id="cp-view-shops-btn"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-hide-small-toggle"]')).not.toBeNull()
    }, LOADED)
    const shopsGroup = host.querySelector('[data-test-id="cp-group-shops"]')!
    expect(shopsGroup.textContent).toContain('FreshMart Market')
    expect(shopsGroup.textContent).not.toContain('Corner Bakery 04')

    // Toggling Hide small OFF reveals Corner Bakery 04
    ;(host.querySelector('[data-test-id="cp-hide-small-toggle"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-group-shops"]')?.textContent).toContain(
        'Corner Bakery 04'
      )
    }, LOADED)
  })

  it('opens CounterpartyDetailDrawer, persists group overrides to /api/settings, and resets to auto', async () => {
    dispose = render(() => <CounterpartiesRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-row-name"]')).not.toBeNull()
    }, LOADED)

    const helenaBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-test-id="cp-row-name"]')
    ).find((b) => b.textContent?.includes('Helena Kovac'))!
    helenaBtn.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="counterparty-detail-drawer"]')).not.toBeNull()
    }, LOADED)

    expect(host.querySelector('[data-test-id="cp-drawer-title"]')?.textContent).toBe('Helena Kovac')
    expect(host.querySelectorAll('[data-test-id="cp-drawer-tx-row"]').length).toBe(2)
    expect(
      host.querySelector<HTMLAnchorElement>('[data-test-id="cp-drawer-all-entries"]')?.href
    ).toContain('#transactions?')

    // Reassign Helena Kovac from People -> Org
    ;(host.querySelector('[data-test-id="cp-group-opt-orgs"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(mockUpdateSetting).toHaveBeenCalledWith(
        'counterparty_overrides_1',
        JSON.stringify({ 'Helena Kovac': 'orgs' })
      )
      expect(host.querySelector('[data-test-id="cp-drawer-reset-auto"]')).not.toBeNull()
    }, LOADED)

    // Reset to auto removes override
    ;(host.querySelector('[data-test-id="cp-drawer-reset-auto"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(mockUpdateSetting).toHaveBeenLastCalledWith(
        'counterparty_overrides_1',
        JSON.stringify({})
      )
      expect(host.querySelector('[data-test-id="cp-drawer-reset-auto"]')).toBeNull()
    }, LOADED)
  })

  /** Open one counterparty's drawer and put it under Companies and groups. */
  async function groupHelena() {
    dispose = render(() => <CounterpartiesRedesign />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-row-name"]')).not.toBeNull()
    }, LOADED)
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-test-id="cp-row-name"]'))
      .find((b) => b.textContent?.includes('Helena Kovac'))!
      .click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-group-opt-orgs"]')).not.toBeNull()
    }, LOADED)
    host.querySelector<HTMLButtonElement>('[data-test-id="cp-group-opt-orgs"]')!.click()
  }

  // The groups are one record, saved whole. The page saved the copy it had on screen: empty after a
  // read that failed, and without what another tab had saved since.
  it('adds a group to the ones stored now, not to the ones it read before', async () => {
    mockGetSettings.mockRejectedValueOnce(new Error('network down')).mockResolvedValue({
      counterparty_overrides_1: JSON.stringify({ 'Corner Bakery': 'shops' }),
    })
    await groupHelena()

    await vi.waitFor(() => {
      expect(mockUpdateSetting).toHaveBeenCalledWith(
        'counterparty_overrides_1',
        JSON.stringify({ 'Corner Bakery': 'shops', 'Helena Kovac': 'orgs' })
      )
    }, LOADED)
  })

  it('writes nothing when the stored groups cannot be read, and says so', async () => {
    mockGetSettings.mockRejectedValue(new Error('network down'))
    await groupHelena()

    await vi.waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Couldn't save counterparty group.", 'error')
    }, LOADED)
    expect(mockUpdateSetting).not.toHaveBeenCalled()
    expect(host.querySelector('[data-test-id="cp-drawer-reset-auto"]')).toBeNull()
  })

  it('auto-falls back to All time when 90 days has no named counterparties', async () => {
    const oldDate = '2024-06-15'
    mockGetTransactions.mockImplementation(async (params?: { date_from?: string }) => {
      if (params?.date_from) return []
      return [
        {
          id: 901,
          description: 'Historical salary',
          amount: 4200,
          date: oldDate,
          beneficiary: '',
          payor: 'Archive Corp',
          category_id: 1,
          currency: 'EUR',
          amount_local: null,
          exchange_rate: 1,
          type: 'income',
          notes: '',
          created_at: `${oldDate}T00:00:00.000Z`,
          updated_at: `${oldDate}T00:00:00.000Z`,
          profile_id: 1,
          account_id: 10,
        },
      ]
    })

    dispose = render(() => <CounterpartiesRedesign />, host)

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Archive Corp')
    }, LOADED)
    const periodSelect = host.querySelector<HTMLSelectElement>('[data-test-id="cp-period-select"]')!
    expect(periodSelect.value).toBe('all')
  })

  it('gates group override writes on View-only profiles', async () => {
    mockReadOnly.value = true
    dispose = render(() => <CounterpartiesRedesign />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cp-row-name"]')).not.toBeNull()
    }, LOADED)
    ;(host.querySelector('[data-test-id="cp-row-name"]') as HTMLButtonElement).click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="counterparty-detail-drawer"]')).not.toBeNull()
    }, LOADED)
    expect(host.querySelector('[data-test-id="cp-drawer-group-picker"]')).toBeNull()
    expect(host.querySelector('[data-test-id="cp-drawer-group-readonly"]')).not.toBeNull()
    expect(mockUpdateSetting).not.toHaveBeenCalled()
  })
})

describe('ImportDataEntry pill view switcher', () => {
  it('renders ARIA tablist pills with aria-selected, roving tabIndex, and Arrow keyboard navigation', async () => {
    dispose = createRoot((disposeRoot) => {
      const flow = createImportFlow({ initialTab: 'google-sheets' })
      const unmount = render(() => <ImportDataEntry flow={flow} />, host)
      return () => {
        unmount()
        disposeRoot()
      }
    })

    const tablist = host.querySelector<HTMLElement>('[role="tablist"][data-tour="import-methods"]')
    expect(tablist).not.toBeNull()

    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    expect(tabs.map((t) => t.getAttribute('data-test-id'))).toEqual([
      'import-tab-google-sheets',
      'import-tab-bank-imports',
      'import-tab-file-upload',
      'import-tab-paste-csv',
    ])
    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      'Google Sheets',
      'Bank Imports',
      'File Upload',
      'Paste CSV',
    ])

    // Initial selection and roving tabIndex
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
    expect(tabs[0]!.tabIndex).toBe(0)
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('false')
    expect(tabs[1]!.tabIndex).toBe(-1)

    // ArrowRight moves to Bank Imports
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await vi.waitFor(() => {
      expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
      expect(tabs[1]!.tabIndex).toBe(0)
      expect(tabs[0]!.tabIndex).toBe(-1)
    }, LOADED)

    // End moves to Paste CSV
    tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await vi.waitFor(() => {
      expect(tabs[3]!.getAttribute('aria-selected')).toBe('true')
      expect(tabs[3]!.tabIndex).toBe(0)
    }, LOADED)

    // ArrowLeft moves to File Upload
    tabs[3]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await vi.waitFor(() => {
      expect(tabs[2]!.getAttribute('aria-selected')).toBe('true')
      expect(tabs[2]!.tabIndex).toBe(0)
    }, LOADED)
  })
})
