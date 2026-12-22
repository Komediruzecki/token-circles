/**
 * The currency amounts are shown in follows the profile that is open (core/shownCurrency.ts), and
 * a page that is already on screen follows with it.
 */
import { createEffect, createRoot } from 'solid-js'
import { beforeEach, describe, expect, it } from 'vitest'
import { formatCurrency, getLocalCurrency } from '../api'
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

  it('follows another tab of this browser', () => {
    const shown: string[] = []
    const dispose = createRoot((end) => {
      createEffect(() => shown.push(getLocalCurrency()))
      return end
    })
    localStorage.setItem('localCurrency', 'CHF')
    window.dispatchEvent(new StorageEvent('storage', { key: 'localCurrency', newValue: 'CHF' }))
    dispose()
    expect(shown).toEqual(['EUR', 'CHF'])
  })

  it('takes no code that is not one', () => {
    showCurrency('USD')
    showCurrency('dollars')
    showCurrency('')
    expect(getLocalCurrency()).toBe('USD')
  })
})
