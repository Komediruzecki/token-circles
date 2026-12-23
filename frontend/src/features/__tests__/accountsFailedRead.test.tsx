/**
 * Accounts when its first read fails: the page's error and Retry, and each figure of the strip a
 * dash named "Not loaded", never "€0" or "0 active accounts". No "No accounts yet" either: nothing
 * answered that there are none. Then Retry reads them. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'

const read = vi.hoisted(() => ({ fail: true }))

vi.mock('../../core/profileList', () => ({
  sharedProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
  freshProfileList: vi.fn(async () => Promise.resolve([{ id: 1, name: 'Me' }])),
}))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(async (path: string) => {
    if (path === '/api/accounts') {
      if (read.fail) throw new Error('offline')
      return [
        {
          id: 1,
          name: 'Sample Current',
          type: 'giro',
          balance: 1840.5,
          currency: 'EUR',
          profile_id: 1,
        },
      ]
    }
    if (path === '/api/dashboard/net-worth?parts=1') throw new Error('offline')
    return []
  }),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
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
  setPage('accounts')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  read.fail = true
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

const strip = () => host.querySelector<HTMLElement>('[data-test-id="accounts-summary"]')!

describe('Accounts when its read fails', () => {
  it('shows a dash for each figure it could not read, not a zero', async () => {
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="accounts-load-error"]')).not.toBeNull()
    })
    const text = strip().textContent ?? ''
    expect(text).not.toMatch(/€|0 active|0 liquid|No credit debt/)
    expect(strip().querySelectorAll('[data-figure="failed"]')).toHaveLength(4)
    expect(strip().querySelector('[data-figure="failed"]')!.textContent).toBe('–Not loaded')
    expect(strip().getAttribute('aria-busy')).toBeNull()
    expect(host.querySelector('[data-test-id="accounts-empty"]')).toBeNull()

    read.fail = false
    host.querySelector<HTMLButtonElement>('[data-test-id="accounts-retry-btn"]')!.click()
    await vi.waitFor(() => {
      expect(strip().querySelector('[data-test-id="summary-balance-value"]')!.textContent).toMatch(
        /€1,841/
      )
    })
    expect(strip().querySelector('[data-figure]')).toBeNull()
  })

  it('waits as bars, busy, until the first answer', async () => {
    read.fail = false
    const { default: AccountsRedesign } = await import('../accountsRedesign/AccountsRedesign')
    dispose = render(() => <AccountsRedesign />, host)
    expect(strip().getAttribute('aria-busy')).toBe('true')
    expect(strip().querySelectorAll('[data-figure="waiting"]')).toHaveLength(4)
    expect(strip().textContent).not.toMatch(/€|\b0 /)
    await vi.waitFor(() => {
      expect(strip().getAttribute('aria-busy')).toBeNull()
    })
    expect(strip().textContent).toMatch(/1 active account/)
  })
})
