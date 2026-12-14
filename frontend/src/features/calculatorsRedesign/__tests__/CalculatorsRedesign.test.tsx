import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'

const mockApiGet = vi.fn()
const mockApiPost = vi.fn()

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiGet: (...args: unknown[]) => mockApiGet(...args),
    apiPost: (...args: unknown[]) => mockApiPost(...args),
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

import CompoundRedesign from '../CompoundRedesign'
import EmergencyFundRedesign from '../EmergencyFundRedesign'
import RentBuyRedesign from '../RentBuyRedesign'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  mockApiGet.mockReset()
  mockApiPost.mockReset()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('Wave-3c Calculators Redesign', () => {
  describe('CompoundRedesign', () => {
    it('renders synchronously with zero network calls, zero Chart.js canvas, and reactive USD/GBP currency', () => {
      localStorage.setItem('localCurrency', 'USD')
      dispose = render(() => <CompoundRedesign />, host)

      expect(mockApiPost).not.toHaveBeenCalled()
      expect(host.querySelectorAll('canvas').length).toBe(0)
      expect(host.querySelector('[data-test-id="compound-chart-svg"]')).not.toBeNull()
      expect(host.querySelector('[data-tour="compound-header"]')).not.toBeNull()
      expect(host.querySelector('[data-tour="calc-compound"]')).not.toBeNull()
      expect(host.textContent).not.toContain('Calculating...')

      // Uses USD everywhere, never hardcoded EUR.
      const balanceText =
        host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      expect(balanceText).toContain('$')
      expect(host.textContent).not.toContain('€')

      // Switching localStorage to GBP + storage event updates currency reactively.
      localStorage.setItem('localCurrency', 'GBP')
      window.dispatchEvent(new StorageEvent('storage', { key: 'localCurrency', newValue: 'GBP' }))
      const gbpText = host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      expect(gbpText).toContain('£')
      expect(host.textContent).not.toContain('$')
    })

    it('updates KPIs immediately on slider/preset changes and reveals Advanced compounding/inflation', () => {
      dispose = render(() => <CompoundRedesign />, host)

      const initialBalance =
        host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      ;(host.querySelector('[data-test-id="compound-preset-30y"]') as HTMLButtonElement).click()
      const balance30y =
        host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      expect(balance30y).not.toBe(initialBalance)

      // Toggle Advanced mode reveals compounding frequency and inflation inputs.
      expect(host.querySelector('[data-test-id="compound-advanced-panel"]')).toBeNull()
      ;(host.querySelector('[data-test-id="compound-mode-advanced"]') as HTMLButtonElement).click()
      expect(host.querySelector('[data-test-id="compound-freq-select"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="compound-inflation-input"]')).not.toBeNull()

      // Toggle Today's money deflates projected balance.
      ;(host.querySelector('[data-test-id="compound-toggle-real"]') as HTMLButtonElement).click()
      const realBalance =
        host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      expect(realBalance).not.toBe(balance30y)
    })
  })

  describe('RentBuyRedesign', () => {
    it('preserves all rent-buy.spec.ts test-ids, props.currency override, and Monthly HOA labeling', () => {
      localStorage.setItem('localCurrency', 'GBP')
      dispose = render(() => <RentBuyRedesign currency="USD" />, host)

      expect(host.querySelectorAll('canvas').length).toBe(0)
      expect(host.querySelector('[data-test-id="rent-buy-header"]')).not.toBeNull()
      expect(host.querySelector('[data-tour="calc-rentbuy"]')).not.toBeNull()

      // All 8 core inputs visible upfront without clicking Advanced.
      for (const id of [
        'rent-monthly-input',
        'rent-increase-input',
        'invest-return-input',
        'horizon-input',
        'home-price-input',
        'down-payment-input',
        'loan-term-input',
        'interest-rate-input',
        'comparison-card',
        'winner-value',
        'savings-value',
        'break-even-value',
        'break-even-message',
        'rent-scenario-card',
        'buy-scenario-card',
        'total-rent-paid',
        'total-mortgage-costs',
        'rent-net-cost',
        'buy-net-cost',
        'rent-buy-chart',
      ]) {
        expect(host.querySelector(`[data-test-id="${id}"]`), `missing ${id}`).not.toBeNull()
      }

      // props.currency ('USD') overrides localStorage ('GBP').
      expect(host.querySelector('[data-test-id="total-rent-paid"]')?.textContent).toContain('$')
      expect(host.querySelector('[data-test-id="break-even-message"]')?.textContent).toMatch(
        /buying becomes cheaper/i
      )

      // Ownership costs are collapsed by default; opening reveals Monthly HOA (not Annual HOA Fees).
      expect(host.querySelector('[data-test-id="hoa-input"]')).toBeNull()
      ;(
        host.querySelector('[data-test-id="rent-buy-ownership-toggle"]') as HTMLButtonElement
      ).click()
      expect(host.querySelector('[data-test-id="hoa-input"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="property-tax-input"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="insurance-input"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="maintenance-input"]')).not.toBeNull()
      expect(host.textContent).toContain('Monthly HOA')
      expect(host.textContent).not.toContain('Annual HOA Fees')
    })

    it('updates scenario card titles dynamically when horizon changes and toggles chart views', () => {
      dispose = render(() => <RentBuyRedesign />, host)
      const horizonInput = host.querySelector('[data-test-id="horizon-input"]') as HTMLInputElement
      horizonInput.value = '25'
      horizonInput.dispatchEvent(new Event('input', { bubbles: true }))

      expect(host.querySelector('[data-test-id="rent-scenario-card"]')?.textContent).toContain(
        'Rent Scenario (25 years)'
      )
      expect(host.querySelector('[data-test-id="buy-scenario-card"]')?.textContent).toContain(
        'Buy Scenario (25 years)'
      )

      // Toggle chart view to Equity vs. invested
      ;(host.querySelector('[data-test-id="rent-buy-chart-wealth"]') as HTMLButtonElement).click()
      expect(host.textContent).toContain('Home principal equity')
    })
  })

  describe('EmergencyFundRedesign', () => {
    it('loads profile baseline in active currency, supports live simulation + restore, and stays read-only safe', async () => {
      localStorage.setItem('localCurrency', 'USD')
      mockApiGet.mockResolvedValue({
        avgMonthlyExpenses: 2400,
        totalEmergencyFund: 11500,
        monthsWithData: 6,
      })

      dispose = render(() => <EmergencyFundRedesign />, host)

      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="emergency-kpi-strip"]')).not.toBeNull()
      })

      expect(mockApiGet).toHaveBeenCalledWith('/api/calculator/emergency-fund')
      expect(host.querySelectorAll('canvas').length).toBe(0)
      expect(host.querySelector('[data-tour="calc-emergency"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="emergency-gauge-svg"]')).not.toBeNull()
      expect(host.querySelector('[data-test-id="emergency-trajectory-svg"]')).not.toBeNull()

      // Uses USD and exact remaining gap ($2,900 left), never hardcoded EUR.
      expect(host.querySelector('[data-test-id="emergency-kpi-spend"]')?.textContent).toBe('$2,400')
      expect(host.querySelector('[data-test-id="emergency-kpi-cash"]')?.textContent).toBe('$11,500')
      expect(host.querySelector('[data-test-id="emergency-kpi-gap"]')?.textContent).toContain(
        '$2,900 left'
      )
      expect(host.textContent).not.toContain('€')

      // Fixes legacy (3, 6, 9 months) copy -> 3, 6, and 12 months.
      expect(host.textContent).toContain('3, 6, and 12 months of monthly expenses')
      expect(host.textContent).not.toContain('3, 6, 9 months')

      // Simulate changing cash to $15,000 -> clears 6-month target ($14,400).
      const cashInput = host.querySelector(
        '[data-test-id="emergency-cash-input"]'
      ) as HTMLInputElement
      cashInput.value = '15000'
      cashInput.dispatchEvent(new Event('input', { bubbles: true }))
      expect(host.querySelector('[data-test-id="emergency-kpi-gap"]')?.textContent).toContain(
        'Target met'
      )
      expect(host.querySelector('[data-test-id="emergency-source-badge"]')?.textContent).toContain(
        'Simulated'
      )

      // Clicking Profile baseline restores $11,500 and live profile label.
      ;(
        host.querySelector('[data-test-id="emergency-profile-baseline"]') as HTMLButtonElement
      ).click()
      expect(host.querySelector('[data-test-id="emergency-kpi-cash"]')?.textContent).toBe('$11,500')
      expect(host.querySelector('[data-test-id="emergency-source-badge"]')?.textContent).toContain(
        'From profile'
      )

      // Read-only WriteGate safety: every button and input is inside or carries data-read-only-ok.
      for (const el of host.querySelectorAll('button, input, select')) {
        expect(
          el.closest('[data-read-only-ok]'),
          `missing data-read-only-ok on ${el.outerHTML}`
        ).not.toBeNull()
      }
    })
  })
})
