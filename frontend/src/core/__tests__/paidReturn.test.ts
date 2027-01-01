/**
 * Back from paying at Stripe, which a bank's app can open in another browser than the one that paid:
 * the app asks for the account first, and Settings gets the plan that was paid for on the far side.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({ mode: 'serverless' }))
vi.mock('../storage/storageFactory', () => ({
  getStorageMode: () => device.mode,
  setStorageMode: (mode: string) => {
    device.mode = mode
  },
}))

import { forgetPaidReturn, notePaidReturn, takePaidReturn } from '../paidReturn'

const PAID = '/?billing=success&plan=basic&interval=annual#settings'
const open = (address: string) => {
  history.replaceState(null, '', address)
  notePaidReturn()
}
const address = () => window.location.pathname + window.location.search + window.location.hash

beforeEach(() => {
  device.mode = 'serverless'
})
afterEach(() => {
  sessionStorage.clear()
  history.replaceState(null, '', '/')
})

describe('the way back from a payment', () => {
  it('asks for the account in a browser that never signed in', () => {
    open(PAID)
    expect(device.mode).toBe('self-hosted')
    expect(address()).toBe('/#settings')
  })

  it('gives Settings the plan that was paid for, once', () => {
    open(PAID)
    expect(takePaidReturn()).toEqual({ plan: 'basic', interval: 'annual' })
    expect(takePaidReturn()).toBeNull()
  })

  it('opens Settings after Google too, which comes back to the plain address', () => {
    open(PAID)
    open('/?twofa=1')
    expect(address()).toBe('/?twofa=1#settings')
    open('/')
    expect(address()).toBe('/#settings')
    expect(takePaidReturn()).toEqual({ plan: 'basic', interval: 'annual' })
  })

  it('leaves the choice to go on with no account, on every load after it', () => {
    open(PAID)
    // What LoginScreen does on "Continue with no account": the mode, the note, and a reload.
    device.mode = 'serverless'
    forgetPaidReturn()
    notePaidReturn()
    expect(device.mode).toBe('serverless')
    open('/')
    expect(address()).toBe('/')
  })

  it('leaves an address that names a page, and a demo link opened in the same tab', () => {
    open(PAID)
    open('/#dashboard')
    expect(address()).toBe('/#dashboard')
    device.mode = 'serverless'
    open('/')
    expect(address()).toBe('/')
  })

  it('is nothing to wait for without an account', () => {
    open(PAID)
    device.mode = 'serverless'
    expect(takePaidReturn()).toBeNull()
  })

  it('names no plan on a link from before the address had one', () => {
    open('/?billing=success#settings')
    expect(takePaidReturn()).toEqual({ plan: null, interval: null })
  })

  it('moves nobody over a payment that was not made, or over any other address', () => {
    for (const other of [
      '/?billing=cancel#settings',
      '/?billing=',
      '/#settings?billing=success',
      '/',
    ]) {
      open(other)
      expect(address()).toBe(other)
    }
    expect(device.mode).toBe('serverless')
    expect(takePaidReturn()).toBeNull()
  })
})
