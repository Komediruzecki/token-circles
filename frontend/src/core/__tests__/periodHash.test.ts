/**
 * The focus period rides on the hash of the page (periodStore), and never on the hash of a route
 * that is not a page: #reset-password carries its token, and the sign-in screen reads
 * #forgot-password.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { initPeriodSync, keepPeriodForReturn, period, setPeriod } from '../periodStore'

let stop: (() => void) | undefined

afterEach(() => {
  stop?.()
  stop = undefined
  history.replaceState(null, '', '/')
})

describe('the period on the address', () => {
  it('is written onto the hash of a page', () => {
    history.replaceState(null, '', '/#budgets')
    stop = initPeriodSync()

    expect(window.location.hash).toMatch(/^#budgets\?/)
  })

  it.each(['#reset-password?token=abc', '#forgot-password'])('stays off %s', (hash) => {
    history.replaceState(null, '', `/${hash}`)
    stop = initPeriodSync()

    expect(window.location.hash).toBe(hash)
  })

  it('stays off #forgot-password when the address changes to it', async () => {
    history.replaceState(null, '', '/')
    stop = initPeriodSync()

    const changed = new Promise((r) => {
      window.addEventListener('hashchange', r, { once: true })
    })
    window.location.hash = '#forgot-password'
    await changed

    expect(window.location.hash).toBe('#forgot-password')
  })

  it('comes back with the tab from Stripe, whose address has none, once', () => {
    history.replaceState(null, '', '/#settings?view=billing&period=2026-03')
    stop = initPeriodSync()
    keepPeriodForReturn()
    stop()

    // The app starts over: this month, until the address or the tab says otherwise.
    const chosen = period()
    setPeriod({ ...chosen, month: chosen.month! + 1 })
    history.replaceState(null, '', '/?billing=success&plan=basic#settings')
    stop = initPeriodSync()
    expect(window.location.hash).toBe('#settings?period=2026-03')
    expect(period()).toEqual(chosen)
    stop()

    setPeriod({ ...chosen, month: chosen.month! + 1 })
    history.replaceState(null, '', '/#settings')
    stop = initPeriodSync()
    expect(window.location.hash).toBe('#settings?period=2026-04')
  })

  it('gives way to the period in the address', () => {
    history.replaceState(null, '', '/#settings?period=2026-03')
    stop = initPeriodSync()
    keepPeriodForReturn()
    stop()

    history.replaceState(null, '', '/#settings?view=billing&period=2026-05')
    stop = initPeriodSync()
    expect(window.location.hash).toBe('#settings?view=billing&period=2026-05')
  })
})
