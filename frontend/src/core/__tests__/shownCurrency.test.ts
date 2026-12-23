/**
 * The currency amounts are shown in follows the profile that is open in this tab
 * (core/shownCurrency.ts), and a page that is already on screen follows with it. Another tab's
 * profile is that tab's.
 */
import { createEffect, createRoot } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatCurrency, getLocalCurrency } from '../api'
import { resetTabProfileForTests } from '../apiProfileScope'
import { showCurrency } from '../shownCurrency'

beforeEach(() => {
  localStorage.clear()
})

describe('the currency amounts are shown in', () => {
  it('is euros until a profile says otherwise', () => {
    expect(getLocalCurrency()).toBe('EUR')
  })

  it('is kept for the next visit, whose first screen comes before the profile list', () => {
    showCurrency('USD')
    expect(getLocalCurrency()).toBe('USD')
    expect(localStorage.getItem('localCurrency')).toBe('USD')
  })

  it('is written again on a page that is already open', () => {
    const shown: string[] = []
    const dispose = createRoot((end) => {
      createEffect(() => shown.push(formatCurrency(1234.5)))
      return end
    })
    showCurrency('USD')
    showCurrency('GBP')
    // Nothing to write again for the currency already shown.
    showCurrency('GBP')
    dispose()
    expect(shown).toEqual(['€1,234.50', '$1,234.50', '£1,234.50'])
  })

  it("stays this tab's when another tab opens a profile in another currency", () => {
    showCurrency('EUR')
    const shown: string[] = []
    const dispose = createRoot((end) => {
      createEffect(() => shown.push(getLocalCurrency()))
      return end
    })
    // Tab B opens a profile in forints: it keeps the last one shown, and tells the others.
    localStorage.setItem('localCurrency', 'HUF')
    window.dispatchEvent(new StorageEvent('storage', { key: 'localCurrency', newValue: 'HUF' }))
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    dispose()
    expect(shown).toEqual(['EUR'])
    expect(formatCurrency(12)).toBe('€12.00')
  })

  it('starts from the last one shown in any tab, as a new tab does', () => {
    localStorage.setItem('localCurrency', 'HUF')
    expect(getLocalCurrency()).toBe('HUF')
    showCurrency('EUR')
    localStorage.setItem('localCurrency', 'CHF')
    expect(getLocalCurrency()).toBe('EUR')
    // A new tab of this browser.
    resetTabProfileForTests()
    expect(getLocalCurrency()).toBe('CHF')
  })

  it('starts from its own after a reload, whatever another tab showed since', async () => {
    showCurrency('EUR')
    localStorage.setItem('localCurrency', 'HUF')
    vi.resetModules()
    const reloaded = await import('../shownCurrency')
    expect(reloaded.getLocalCurrency()).toBe('EUR')
  })

  it('takes no code that is not one', () => {
    showCurrency('USD')
    showCurrency('dollars')
    showCurrency('')
    expect(getLocalCurrency()).toBe('USD')
  })
})
