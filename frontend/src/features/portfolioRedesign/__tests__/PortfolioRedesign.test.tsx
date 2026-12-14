import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'
import type * as ProfileAccessModule from '../../../core/profileAccess'
import type { PortfolioHolding } from '../../../types/models'

const mockApiHouseholdGet = vi.fn()
const mockApiPost = vi.fn()
const mockApiPut = vi.fn()
const mockApiDelete = vi.fn()
let mockReadOnly = false

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
    apiPut: (...args: unknown[]) => mockApiPut(...args),
    apiDelete: (...args: unknown[]) => mockApiDelete(...args),
    showToast: vi.fn(),
  }
})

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

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return {
    ...actual,
    activeIsReadOnly: () => mockReadOnly,
  }
})

import ConfirmDialog from '../../../components/ConfirmDialog'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { classifyHolding, dynamicClassFilters, enrichHoldings } from '../portfolioModel'
import PortfolioRedesign from '../PortfolioRedesign'

function makeHolding(overrides: Partial<PortfolioHolding> = {}): PortfolioHolding {
  return {
    id: 1,
    ticker: 'VWCE',
    shares: 100,
    purchase_price: 105,
    purchase_date: '2025-03-10',
    notes: 'Vanguard FTSE All-World UCITS ETF',
    profile_id: 1,
    created_at: '2025-03-10T10:00:00Z',
    currentPrice: 120,
    marketValue: 12000,
    costBasis: 10500,
    gain: 1500,
    gainPercent: 14.29,
    ...overrides,
  }
}

describe('portfolioModel pure helpers', () => {
  beforeEach(() => {
    localStorage.setItem('localCurrency', 'EUR')
  })

  it('classifies ETFs, Equities, Bonds & Gold, and Crypto cleanly from ticker and description', () => {
    expect(classifyHolding('VWCE')).toBe('ETFs')
    expect(classifyHolding('MSFT', 'Microsoft Corporation')).toBe('Equities')
    expect(classifyHolding('SGLD', 'Invesco Physical Gold ETC')).toBe('Bonds & Gold')
    expect(classifyHolding('BTC', 'Bitcoin')).toBe('Crypto')
    expect(classifyHolding('CUSTOM', 'Global Bond Aggregate')).toBe('Bonds & Gold')
  })

  it('enriches holdings with live quotes, day change, weights, and dynamic class filters', () => {
    const holdings = [
      makeHolding({ id: 1, ticker: 'VWCE', shares: 100, purchase_price: 100 }),
      makeHolding({
        id: 2,
        ticker: 'AAPL',
        shares: 20,
        purchase_price: 150,
        notes: 'Apple Inc.',
        currentPrice: 200,
        marketValue: 4000,
      }),
    ]
    const enriched = enrichHoldings(
      holdings,
      {
        VWCE: { price: 125, change: 2.5, changePercent: 2.04, currency: 'EUR' },
      },
      'EUR'
    )
    expect(enriched[0]!.marketValue).toBeCloseTo(12500, 2)
    expect(enriched[0]!.gain).toBeCloseTo(2500, 2)
    expect(enriched[0]!.dayDelta).toBeCloseTo(250, 2)
    expect(enriched[0]!.weightPct).toBeCloseTo((12500 / 16500) * 100, 2)
    expect(enriched[1]!.dayDelta).toBeNull()

    const filters = dynamicClassFilters(enriched)
    expect(filters.map((f) => `${f.id}:${f.count}`)).toEqual(['all:2', 'ETFs:1', 'Equities:1'])
  })
})

describe('PortfolioRedesign component integration', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  const holdingsFixture: PortfolioHolding[] = [
    makeHolding({
      id: 1,
      ticker: 'VWCE',
      shares: 100,
      purchase_price: 105,
      currentPrice: 120,
      marketValue: 12000,
      notes: 'Vanguard FTSE All-World',
    }),
    makeHolding({
      id: 2,
      ticker: 'MSFT',
      shares: 15,
      purchase_price: 350,
      currentPrice: 410,
      marketValue: 6150,
      notes: 'Microsoft Corp',
    }),
    makeHolding({
      id: 3,
      ticker: 'SGLD',
      shares: 20,
      purchase_price: 190,
      currentPrice: 215,
      marketValue: 4300,
      notes: 'Physical Gold ETC',
    }),
  ]

  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('localCurrency', 'EUR')
    mockReadOnly = false
    __resetDataVersionsForTest()
    setProfiles([{ id: 1, name: 'Personal', created_at: '2026-01-01' }] as never)
    setCurrentProfile({ id: 1, name: 'Personal', created_at: '2026-01-01' } as never)
    setPage('portfolio')
    window.history.replaceState(null, '', '#portfolio')
    mockApiHouseholdGet.mockReset()
    mockApiPost.mockReset()
    mockApiPut.mockReset()
    mockApiDelete.mockReset()

    mockApiHouseholdGet.mockImplementation(async (url: string) => {
      if (url === '/api/portfolio/holdings') return holdingsFixture
      if (url === '/api/portfolio/summary') {
        return {
          totalValue: 22450,
          totalCostBasis: 19550,
          totalGain: 2900,
          totalGainPercent: 14.83,
          holdingCount: 3,
        }
      }
      return []
    })

    host = document.createElement('div')
    document.body.append(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.restoreAllMocks()
  })

  it('drops .instrument-deck, renders KPI strip, dynamic class filters, RankedBars toggle, and HoldingDetailDrawer with ConfirmButton delete', async () => {
    dispose = render(
      () => (
        <>
          <PortfolioRedesign />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="portfolio-header"]')).not.toBeNull()
      expect(host.querySelectorAll('[data-test-id="portfolio-holding-row"]').length).toBe(3)
    })

    // Zero .instrument-deck black override anywhere
    expect(host.querySelector('.instrument-deck')).toBeNull()
    expect(host.innerHTML).not.toContain('instrument-deck')
    // Zero legacy subtitle
    expect(host.textContent).not.toContain('Track your investments and monitor performance')
    // KPI strip and Allocation RankedBars render
    expect(host.querySelector('[data-test-id="portfolio-summary"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="portfolio-allocation-bars"]')).not.toBeNull()

    // Dynamic class filter narrows holdings table
    ;(host.querySelector('[data-test-id="portfolio-filter-etfs"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="portfolio-holding-row"]').length).toBe(1)
    })
    ;(host.querySelector('[data-test-id="portfolio-filter-all"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="portfolio-holding-row"]').length).toBe(3)
    })

    // Allocation RankedBars toggles Holding <-> Class
    ;(host.querySelector('[data-test-id="alloc-mode-class"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="alloc-mode-class"]')?.getAttribute('aria-pressed')
      ).toBe('true')
    })

    // Clicking a holding row opens HoldingDetailDrawer with inline edit and ConfirmButton delete
    ;(host.querySelector('[data-test-id="portfolio-holding-row"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="holding-detail-drawer"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="holding-drawer-shares"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="holding-drawer-save"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="holding-delete-btn"]')).not.toBeNull()

    // Clicking Delete opens accessible ConfirmDialog alertdialog (never window.confirm)
    const confirmSpy = vi.spyOn(window, 'confirm')
    ;(host.querySelector('[data-test-id="holding-delete-btn"]') as HTMLButtonElement).click()
    await vi.waitFor(() => {
      expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    mockApiDelete.mockResolvedValueOnce({ ok: true })
    const confirmBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')
    ).find((b) => b.textContent?.trim() === 'Delete')
    expect(confirmBtn).toBeDefined()
    confirmBtn!.click()
    await vi.waitFor(() => {
      expect(mockApiDelete).toHaveBeenCalledWith('/api/portfolio/holdings/1')
    })
  })

  it('hides edit and delete mutations on View-only profile while keeping Refresh prices and filter pills working', async () => {
    mockReadOnly = true
    dispose = render(
      () => (
        <>
          <PortfolioRedesign />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="portfolio-holding-row"]').length).toBe(3)
    })

    expect(host.querySelector('[data-test-id="refresh-prices-btn"]')).not.toBeNull()
    ;(host.querySelector('[data-test-id="portfolio-holding-row"]') as HTMLElement).click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="holding-detail-drawer"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="holding-drawer-save"]')).toBeNull()
    expect(host.querySelector('[data-test-id="holding-delete-btn"]')).toBeNull()
  })
})
