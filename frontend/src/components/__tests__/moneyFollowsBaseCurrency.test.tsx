/**
 * Amounts are shown in the base currency.
 *
 * The legacy components formatted money with a currency code written into them: euros in the
 * heatmap tooltip and the rent-or-buy calculator, dollars in the recurring list. A profile keeping
 * its books in pounds saw another currency's symbol on its own numbers. The subscription catalog
 * and the auto-categorize modal have the same cases in their own test files.
 *
 * These render what ships in their place: the heatmap on Analytics (components/charts/HeatGrid),
 * the Bills page's list of recurring bills (features/billsRedesign) read through the real
 * local-first router, and the rent-or-buy calculator (features/calculatorsRedesign). Every name
 * and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isoDay } from '../../../../shared/contract/helpers'
import { billForm } from '../../../../shared/contract/scenarios/bills'
import { apiPost } from '../../core/api'
import { setPage } from '../../core/appStore'
import { currencySymbol } from '../../core/currencies'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import RentBuyRedesign from '../../features/calculatorsRedesign/RentBuyRedesign'
import { HeatGrid } from '../charts'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../../features/billsRedesign/BillsRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 60_000)

beforeEach(() => {
  localStorage.setItem('localCurrency', 'GBP')
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('money follows the base currency', () => {
  it('the bills list shows a bill in the base currency', async () => {
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('selectedProfileIds', '[1]')
    __resetDataVersionsForTest()
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
    await db.add('profiles', { id: 1, name: 'Sample Self', created_at: '2026-01-01T00:00:00.000Z' })
    await apiPost(
      '/api/bills',
      billForm({ name: 'Sample Rent', amount: 500, dueDate: isoDay(new Date()) })
    )

    setPage('bills')
    const { default: BillsRedesign } = await import('../../features/billsRedesign/BillsRedesign')
    dispose = render(() => <BillsRedesign />, host)

    const amount = await vi.waitFor(
      () => {
        const found = host.querySelector('[data-test-id="recurring-row-amount"]')
        expect(found, 'the bill is not listed').not.toBeNull()
        return found!
      },
      { timeout: 10_000 }
    )
    expect(amount.textContent).toContain('£500.00')
    expect(amount.textContent).not.toMatch(/[$€]/)
  })

  it('the heatmap shows a day in the base currency', () => {
    dispose = render(
      () => (
        <HeatGrid
          sentence="Daily spending heatmap for 2026"
          mode="year"
          year={2026}
          today="2026-12-31"
          days={[{ date: '2026-03-14', amount: 12.5 }]}
        />
      ),
      host
    )
    const cell = host.querySelector('[data-date="2026-03-14"]')
    expect(cell, 'no cell for 14 March').not.toBeNull()
    expect(cell!.getAttribute('aria-label')).toContain('£12.50')

    cell!.dispatchEvent(new MouseEvent('mouseenter'))
    expect(host.querySelector('[data-test-id="svg-chart-tooltip-amount"]')?.textContent).toBe(
      '£12.50'
    )
  })

  it('the rent-or-buy calculator shows its results in the base currency', () => {
    dispose = render(() => <RentBuyRedesign />, host)

    const rentPaid = host.querySelector('[data-test-id="total-rent-paid"]')
    expect(rentPaid, 'the calculator shows no results on open').not.toBeNull()
    expect(rentPaid!.textContent).toMatch(/£[\d,]+/)
    expect(rentPaid!.textContent).not.toMatch(/[$€]/)
  })

  it('a currency passed to the calculator still wins over the base currency', () => {
    dispose = render(() => <RentBuyRedesign currency="CHF" />, host)

    const rentPaid = host.querySelector('[data-test-id="total-rent-paid"]')?.textContent ?? ''
    expect(rentPaid).toMatch(/CHF\s?[\d,]+/)
    expect(rentPaid).not.toContain('£')
  })
})

describe('currencySymbol', () => {
  it('is the symbol where the locale has one, and the code where it does not', () => {
    expect(currencySymbol('GBP', 'en-US')).toBe('£')
    expect(currencySymbol('EUR', 'en-US')).toBe('€')
    expect(currencySymbol('CHF', 'en-US')).toBe('CHF')
  })

  it('falls back to the code for a code Intl rejects', () => {
    expect(currencySymbol('not-a-code')).toBe('not-a-code')
  })
})
