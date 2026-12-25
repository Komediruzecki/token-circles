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

import { forgetProfile, openProfile } from '../../../core/apiProfileScope'
import { setCurrentProfile } from '../../../core/appStore'
import { showCurrency } from '../../../core/shownCurrency'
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
      showCurrency('USD')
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

      // Another tab showing francs changes nothing here: its currency is that tab's.
      localStorage.setItem('localCurrency', 'CHF')
      window.dispatchEvent(new StorageEvent('storage', { key: 'localCurrency', newValue: 'CHF' }))
      expect(
        host.querySelector('[data-test-id="compound-kpi-balance"]')?.textContent ?? ''
      ).toContain('$')

      // This tab showing GBP (a profile in pounds opened here) updates currency reactively.
      showCurrency('GBP')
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

    it('names in the key only the strings that are drawn', () => {
      dispose = render(() => <CompoundRedesign />, host)
      const key = () =>
        [...host.querySelectorAll('[class*="legendItem"]')].map((e) => e.textContent?.trim())
      expect(key()).toContain('Interest earned')
      expect(key()).not.toContain('Loss')

      const rate = host.querySelector<HTMLInputElement>('#ci-rate-num')!
      rate.value = '-5'
      rate.dispatchEvent(new InputEvent('input', { bubbles: true }))
      rate.dispatchEvent(new Event('change', { bubbles: true }))
      expect(host.querySelector('[data-kind="short"]')).not.toBeNull()
      expect(key()).toContain('Loss')
      expect(key()).not.toContain('Interest earned')
    })

    it('a negative return shows a loss, not +$0 interest', () => {
      localStorage.setItem('localCurrency', 'USD')
      dispose = render(() => <CompoundRedesign />, host)
      const rate = host.querySelector('[data-test-id="compound-rate-input"]') as HTMLInputElement
      rate.value = '-5'
      rate.dispatchEvent(new Event('input', { bubbles: true }))

      const interest = host.querySelector('[data-test-id="compound-kpi-interest"]')?.textContent
      expect(interest).toMatch(/^-\$[\d,]+$/)
    })
  })

  describe('RentBuyRedesign', () => {
    it('keeps the labels at the lines ends clear of the strings, and the years apart', () => {
      // The room a chart has in a 320 and a 390 px phone, and on a desk.
      for (const width of [254, 324, 680]) {
        const box = vi
          .spyOn(Element.prototype, 'getBoundingClientRect')
          .mockReturnValue({ width, height: 264, x: 0, y: 0, top: 0, left: 0 } as DOMRect)
        const inner = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width)
        dispose = render(() => <RentBuyRedesign currency="CHF" />, host)
        const chart = host.querySelector('[data-test-id="rent-buy-chart"]')!
        const drawing = chart.matches('svg') ? chart : chart.querySelector('svg[viewBox]')!
        expect(drawing.getAttribute('viewBox')).toContain(` ${String(width)} `)
        for (const view of ['Net cost', 'Total cash paid', 'Equity vs. invested']) {
          const button = [...host.querySelectorAll('button')].find((b) =>
            b.textContent?.includes(view)
          )
          expect(button, view).toBeDefined()
          button!.click()
          const at = `${String(width)}: ${view}`
          const end = Number(
            chart.querySelector('[class*="endpointDotSecondary"]')!.getAttribute('cx')
          )
          const labels = [...chart.querySelectorAll('[data-chart-label="end"]')]
          expect(labels, at).toHaveLength(2)
          for (const label of labels)
            expect(Number(label.getAttribute('x')), at).toBeGreaterThanOrEqual(end + 7.9)
          const years = [...chart.querySelectorAll('text')]
            .filter((t) => /^Yr \d+$/.test(t.textContent ?? ''))
            .map((t) => Number(t.getAttribute('x')))
          expect(years.length, at).toBeGreaterThanOrEqual(3)
          for (let k = 1; k < years.length; k++)
            expect(years[k]! - years[k - 1]!, at).toBeGreaterThanOrEqual(35)
        }
        dispose()
        dispose = undefined
        host.replaceChildren()
        box.mockRestore()
        inner.mockRestore()
      }
    })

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
      // Defaults: a 7% return against 3% home value growth leaves the renter narrowly ahead.
      expect(host.querySelector('[data-test-id="break-even-message"]')?.textContent).toMatch(
        /renting leaves you ahead/i
      )
      expect(host.querySelector('[data-test-id="winner-value"]')?.textContent).toBe('Renting')

      // Home value growth is an input, and it can flip the verdict.
      const appreciation = host.querySelector(
        '[data-test-id="appreciation-input"]'
      ) as HTMLInputElement
      expect(appreciation.value).toBe('3')
      appreciation.value = '5'
      appreciation.dispatchEvent(new Event('input', { bubbles: true }))
      expect(host.querySelector('[data-test-id="winner-value"]')?.textContent).toBe('Buying')
      expect(host.querySelector('[data-test-id="break-even-message"]')?.textContent).toMatch(
        /buying becomes cheaper/i
      )

      // So can the invest-return input, which the verdict used to ignore.
      const invest = host.querySelector('[data-test-id="invest-return-input"]') as HTMLInputElement
      invest.value = '12'
      invest.dispatchEvent(new Event('input', { bubbles: true }))
      expect(host.querySelector('[data-test-id="winner-value"]')?.textContent).toBe('Renting')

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
        'Rent scenario (25 years)'
      )
      expect(host.querySelector('[data-test-id="buy-scenario-card"]')?.textContent).toContain(
        'Buy scenario (25 years)'
      )

      // Toggle chart view to Equity vs. invested
      ;(host.querySelector('[data-test-id="rent-buy-chart-wealth"]') as HTMLButtonElement).click()
      expect(host.textContent).toContain('Home value minus loan owed')
    })

    it('shows a negative net cost as a negative number, drawn below a zero gridline', () => {
      dispose = render(() => <RentBuyRedesign currency="USD" />, host)
      const appreciation = host.querySelector(
        '[data-test-id="appreciation-input"]'
      ) as HTMLInputElement
      appreciation.value = '8'
      appreciation.dispatchEvent(new Event('input', { bubbles: true }))

      // The home outgrows everything paid into it, so buying's net cost drops below zero.
      expect(host.querySelector('[data-test-id="buy-net-cost"]')?.textContent).toMatch(/-\$[\d,]+/)
      const ticks = Array.from(
        host.querySelectorAll('[data-test-id="rent-buy-chart-svg"] text')
      ).map((t) => t.textContent ?? '')
      expect(ticks).toContain('$0')
      expect(ticks.some((t) => /^-\$/.test(t))).toBe(true)
    })

    describe('keeps what was typed for each profile', () => {
      const rent = () =>
        host.querySelector('[data-test-id="rent-monthly-input"]') as HTMLInputElement
      const type = (value: string) => {
        rent().value = value
        rent().dispatchEvent(new Event('input', { bubbles: true }))
      }
      const profile = (id: number, name: string) => {
        openProfile(id)
        setCurrentProfile({ id, name } as never)
      }
      const kept = (id: number) =>
        JSON.parse(localStorage.getItem(`rentBuyCalculatorSettings:account:${id}`) ?? 'null') as {
          rentMonthly: number
        } | null

      beforeEach(() => {
        localStorage.setItem('finance_storage_mode', 'self-hosted')
        profile(1, 'Ana')
      })
      afterEach(() => {
        forgetProfile()
        setCurrentProfile(null)
      })

      it('opens another profile with its own figures, and saves the last keys under the first', () => {
        dispose = render(() => <RentBuyRedesign />, host)
        const usual = rent().value
        type('1.150')
        // Switched before the page had saved it.
        profile(2, 'Flat')
        expect(rent().value).toBe(usual)
        expect(kept(1)?.rentMonthly).toBe(1150)
        type('800')
        dispose()
        expect(kept(2)?.rentMonthly).toBe(800)

        profile(1, 'Ana')
        dispose = render(() => <RentBuyRedesign />, host)
        expect(rent().value).toBe('1150')
      })

      it('saves nothing for a profile that only looked', () => {
        dispose = render(() => <RentBuyRedesign />, host)
        dispose()
        expect(kept(1)).toBeNull()
      })

      it('hands what one entry kept for the whole browser to a profile of their own', () => {
        const old = JSON.stringify({ rentMonthly: 975 })
        localStorage.setItem('rentBuyCalculatorSettings', old)
        profile(3, 'Example Mid Income')
        dispose = render(() => <RentBuyRedesign />, host)
        expect(rent().value).not.toBe('975')
        expect(localStorage.getItem('rentBuyCalculatorSettings')).toBe(old)

        profile(1, 'Ana')
        expect(rent().value).toBe('975')
        expect(localStorage.getItem('rentBuyCalculatorSettings')).toBeNull()
        // Once: the next profile starts with the page's own figures.
        profile(2, 'Flat')
        expect(rent().value).not.toBe('975')
      })
    })
  })

  describe('EmergencyFundRedesign', () => {
    it('shows overdrawn savings as a negative balance with a longer gap, not as $0', async () => {
      localStorage.setItem('localCurrency', 'USD')
      mockApiGet.mockResolvedValue({
        avgMonthlyExpenses: 2000,
        totalEmergencyFund: -1500,
        monthsWithData: 6,
      })
      dispose = render(() => <EmergencyFundRedesign />, host)
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="emergency-kpi-cash"]')?.textContent).toBe(
          '-$1,500'
        )
      })
      // Six months of 2,000 is 12,000, and the account first has to climb back from -1,500.
      expect(host.querySelector('[data-test-id="emergency-kpi-gap"]')?.textContent).toContain(
        '$13,500 left'
      )
      expect(host.querySelector('[data-test-id="emergency-kpi-runway"]')?.textContent).toBe(
        '-0.8 mo'
      )
      expect(host.querySelector('[data-test-id="emergency-chart-lead"]')?.textContent).toContain(
        'overdrawn by $1,500'
      )
      const ticks = Array.from(
        host.querySelectorAll('[data-test-id="emergency-trajectory-svg"] text')
      ).map((t) => t.textContent ?? '')
      expect(ticks.some((t) => /^-\$/.test(t))).toBe(true)
    })

    it('names the month the goal is met beside the line, never on it', async () => {
      mockApiGet.mockResolvedValue({
        avgMonthlyExpenses: 2400,
        totalEmergencyFund: 3500,
        monthsWithData: 6,
      })
      dispose = render(() => <EmergencyFundRedesign />, host)
      const chart = '[data-test-id="emergency-trajectory-svg"]'
      await vi.waitFor(() => {
        expect(host.querySelector(`${chart} [data-chart-label="crossing"]`)).not.toBeNull()
      })
      const read = (el: Element, names: string[]) =>
        names.map((name) => Number(el.getAttribute(name)))
      const [x, y, width, height] = read(
        host.querySelector(`${chart} [data-chart-label="crossing"]`)!,
        ['x', 'y', 'width', 'height']
      )
      const [cx, cy] = read(host.querySelector(`${chart} [class*="warmMarkerDot"]`)!, ['cx', 'cy'])
      // The line climbs to the right through the crossing: above it and to its left there is none.
      expect(x! + width!).toBeLessThan(cx!)
      expect(y! + height!).toBeLessThan(cy!)
    })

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

      // The tiers are 3, 6, and 12 months, not the legacy 3, 6, 9.
      for (const months of [3, 6, 12]) {
        expect(host.querySelector(`[data-test-id="emergency-tier-${months}"]`)).not.toBeNull()
      }
      expect(host.querySelector('[data-test-id="emergency-tier-9"]')).toBeNull()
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
