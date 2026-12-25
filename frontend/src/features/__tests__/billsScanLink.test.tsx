/**
 * Getting started's subscription step links to `#bills?scan=1`: the Bills & Subscriptions page opens
 * the subscription scan, on the Subscriptions tab it belongs to. Run against the real local-first
 * router on fake-indexeddb, with the page that ships (features/billsRedesign/BillsRedesign.tsx).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import BillsRedesign from '../billsRedesign/BillsRedesign'

let host: HTMLDivElement
let dispose: (() => void) | undefined

const OWN = { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' }
/** The same profile as a member sees it when its owner shares it as View only. */
const VIEW_ONLY = { ...OWN, visibility: 'household_view', is_owner: 0, household_id: 9 }

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', OWN)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([OWN] as never)
  setCurrentProfile(OWN as never)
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
  setPage('bills')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  history.replaceState(null, '', '#')
  setProfiles([OWN] as never)
  setCurrentProfile(OWN as never)
  vi.unstubAllGlobals()
})

async function mountPage(): Promise<void> {
  dispose = render(() => <BillsRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="bills-tab-subscriptions"]')).not.toBeNull()
  })
}

/** The scan is on the page shut too, faded out and inert; open, it is a modal dialog. */
const scanOpen = () =>
  host.querySelector('[data-test-id="sub-scan-modal"]')?.getAttribute('aria-modal') === 'true'

const subscriptionsTabActive = () =>
  host.querySelector('[data-test-id="bills-tab-subscriptions"]')!.getAttribute('aria-selected') ===
  'true'

describe('arriving from Getting started', () => {
  it('opens the scan on the Subscriptions tab, once', async () => {
    history.replaceState(null, '', '#bills?scan=1')
    await mountPage()

    await vi.waitFor(() => {
      expect(scanOpen()).toBe(true)
    })
    expect(subscriptionsTabActive()).toBe(true)
    expect(window.location.hash).toBe('#bills')
  })

  it('opens it for a link that arrives once the page is open', async () => {
    history.replaceState(null, '', '#bills')
    await mountPage()
    expect(scanOpen()).toBe(false)
    expect(subscriptionsTabActive()).toBe(false)

    history.replaceState(null, '', '#bills?scan=1')
    window.dispatchEvent(new HashChangeEvent('hashchange'))

    await vi.waitFor(() => {
      expect(scanOpen()).toBe(true)
    })
    expect(subscriptionsTabActive()).toBe(true)
  })

  it('on a View only profile shows the Subscriptions tab and opens no scan, which would add', async () => {
    setProfiles([VIEW_ONLY] as never)
    setCurrentProfile(VIEW_ONLY as never)
    history.replaceState(null, '', '#bills?scan=1')
    await mountPage()

    await vi.waitFor(() => {
      expect(subscriptionsTabActive()).toBe(true)
    })
    expect(window.location.hash).toBe('#bills')
    expect(scanOpen()).toBe(false)
  })
})

describe('with nothing imported yet', () => {
  it('the scan says there is nothing to scan and offers an import, which closes it', async () => {
    history.replaceState(null, '', '#bills?scan=1')
    await mountPage()

    const nothing = await vi.waitFor(() => {
      const el = host.querySelector('[data-test-id="sub-scan-nothing"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(nothing.textContent).toContain('No transactions to scan yet')
    expect(host.querySelector('[data-test-id="sub-scan-empty"]')).toBeNull()
    const link = host.querySelector<HTMLAnchorElement>('[data-test-id="sub-scan-import"]')
    expect(link?.getAttribute('href')).toBe('#import/bank')
    link!.click()
    expect(scanOpen()).toBe(false)
  })

  it('with transactions and no subscription among them, it says none were found, and offers a statement to import', async () => {
    const db = await getDB()
    await db.add('transactions', {
      id: 1,
      profile_id: 1,
      account_id: 1,
      type: 'expense',
      amount: 12,
      date: '2026-10-01',
      description: 'Sample Groceries',
    })
    history.replaceState(null, '', '#bills?scan=1')
    await mountPage()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="sub-scan-empty"]')).not.toBeNull()
    })
    expect(host.querySelector('[data-test-id="sub-scan-nothing"]')).toBeNull()
    // The line under it used to say so in words, "Import transactions, then rescan", with no way there.
    expect(host.querySelector('[data-test-id="sub-scan-import"]')?.getAttribute('href')).toBe(
      '#import/bank'
    )
  })
})
