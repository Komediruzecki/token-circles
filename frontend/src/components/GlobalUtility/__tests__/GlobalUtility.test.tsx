import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage, setSidebarCollapsed, useAppState } from '../../../core/appStore'
import {
  globalUnreadActivity,
  globalUtilityPanel,
  registerDashboardFocusHandler,
  resetGlobalUtilityStoreForTests,
  selectDashboardFocusGlobal,
  setGlobalUnreadActivity,
  setGlobalUtilityHostMounted,
} from '../../../core/globalUtilityStore'
import { resetRailStateForTests } from '../../OrbitRail/railState'
import { GlobalHeaderActions } from '../GlobalHeaderActions'
import { GlobalUtilityHost } from '../GlobalUtilityHost'

vi.mock('../../../features/dashboardRedesign/activityStore', () => ({
  getUnreadActivityCount: () => 2,
  refreshActivityFeeds: () => Promise.resolve(),
}))

vi.mock('../../../features/dashboardRedesign/SearchPanel', () => ({
  default: (props: { activePage?: string; onClose: () => void }) => (
    <div data-test-id="mock-search-panel" data-active-page={props.activePage ?? ''}>
      <input data-test-id="dashboard-search-input" type="text" />
      <button
        type="button"
        data-test-id="mock-search-close"
        onClick={() => {
          props.onClose()
        }}
      >
        Close
      </button>
    </div>
  ),
}))

vi.mock('../../../features/dashboardRedesign/ActivityPanel', () => ({
  default: (props: { onSelectFocus: (f: string) => void; onClose: () => void }) => (
    <div data-test-id="mock-activity-panel">
      <button
        type="button"
        data-test-id="mock-activity-jump"
        onClick={() => {
          props.onSelectFocus('progress')
          props.onClose()
        }}
      >
        View progress
      </button>
    </div>
  ),
}))

const disposers: (() => void)[] = []

function stubViewport(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone ? /max-width/.test(query) : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  resetRailStateForTests()
}

beforeEach(() => {
  stubViewport(false)
  resetGlobalUtilityStoreForTests()
  setPage('dashboard')
  setSidebarCollapsed(true)
  window.history.replaceState(null, '', '#dashboard')
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  resetGlobalUtilityStoreForTests()
  vi.unstubAllGlobals()
  resetRailStateForTests()
})

describe('GlobalHeaderActions & GlobalUtilityHost', () => {
  it('renders only the active page inline buttons across keep-alive pages and shows fallback on un-registered pages', () => {
    setGlobalUtilityHostMounted(true)
    setGlobalUnreadActivity(3)
    const host = document.createElement('div')
    document.body.append(host)

    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions variant="fallback" />
            <GlobalHeaderActions page="dashboard" />
            <GlobalHeaderActions page="accounts" />
          </>
        ),
        host
      )
    )

    // On Dashboard: dashboard-search/activity rendered once, fallback hidden, accounts hidden.
    expect(host.querySelectorAll('[data-global-utility="search"]')).toHaveLength(1)
    expect(host.querySelector('[data-test-id="dashboard-search"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-activity-dot"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="global-utility-bar"]')).toBeNull()

    // Switch to Accounts: global-search/activity rendered once inside Accounts, fallback still hidden.
    setPage('accounts')
    expect(host.querySelectorAll('[data-global-utility="search"]')).toHaveLength(1)
    expect(host.querySelector('[data-test-id="global-search"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="dashboard-search"]')).toBeNull()
    expect(host.querySelector('[data-test-id="global-utility-bar"]')).toBeNull()

    // Switch to Settings (no inline header actions): fallback bar takes over with one trigger pair.
    setPage('settings')
    expect(host.querySelectorAll('[data-global-utility="search"]')).toHaveLength(1)
    expect(host.querySelector('[data-test-id="global-utility-bar"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="global-search"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="global-activity-dot"]')).not.toBeNull()
  })

  it('hands off Search and Activity triggers cleanly to the phone RailStrip under 768 px', () => {
    stubViewport(true)
    setGlobalUtilityHostMounted(true)
    setPage('dashboard')
    const host = document.createElement('div')
    document.body.append(host)

    disposers.push(
      render(
        () => (
          <>
            <div data-test-id="strip-host">
              <GlobalHeaderActions variant="strip" />
            </div>
            <div data-test-id="header-host">
              <GlobalHeaderActions page="dashboard" />
            </div>
            <GlobalHeaderActions variant="fallback" />
          </>
        ),
        host
      )
    )

    // Phone strip owns the single trigger pair (preserving dashboard-* ids on Dashboard).
    const stripHost = host.querySelector('[data-test-id="strip-host"]')!
    const headerHost = host.querySelector('[data-test-id="header-host"]')!
    expect(stripHost.querySelector('[data-test-id="dashboard-search"]')).not.toBeNull()
    expect(stripHost.querySelector('[data-test-id="dashboard-activity"]')).not.toBeNull()
    expect(headerHost.querySelectorAll('button')).toHaveLength(0)
    expect(host.querySelectorAll('[data-global-utility="search"]')).toHaveLength(1)

    // Navigating to Transactions switches the strip ids to global-* without duplicating controls.
    setPage('transactions')
    expect(stripHost.querySelector('[data-test-id="global-search"]')).not.toBeNull()
    expect(stripHost.querySelector('[data-test-id="global-activity"]')).not.toBeNull()
  })

  it('opens Search on `/` from any page, ignores inputs and modals, closes on page switch or drawer open, and navigates to Dashboard focus', () => {
    setPage('accounts')
    const host = document.createElement('div')
    document.body.append(host)

    const focusSpy = vi.fn()
    registerDashboardFocusHandler(focusSpy)

    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions page="accounts" />
            <GlobalUtilityHost />
            <input type="text" data-test-id="other-input" />
          </>
        ),
        host
      )
    )

    expect(globalUnreadActivity()).toBe(2)

    // Typing `/` inside an input must not open global Search.
    const otherInput = host.querySelector('[data-test-id="other-input"]') as HTMLInputElement
    otherInput.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    expect(globalUtilityPanel()).toBeNull()

    // Pressing `/` on document opens global Search with activePage='accounts'.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    expect(globalUtilityPanel()).toBe('search')
    expect(
      host.querySelector('[data-test-id="mock-search-panel"]')?.getAttribute('data-active-page')
    ).toBe('accounts')

    // Pressing Escape closes the panel and restores focus to the trigger button.
    const searchBtn = host.querySelector('[data-test-id="global-search"]') as HTMLButtonElement
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(globalUtilityPanel()).toBeNull()
    expect(document.activeElement).toBe(searchBtn)

    // Opening Activity and jumping to a Dashboard focus switches back to Dashboard.
    const activityBtn = host.querySelector('[data-test-id="global-activity"]') as HTMLButtonElement
    activityBtn.click()
    expect(globalUtilityPanel()).toBe('activity')
    ;(host.querySelector('[data-test-id="mock-activity-jump"]') as HTMLButtonElement).click()
    expect(useAppState().page).toBe('dashboard')
    expect(window.location.hash).toBe('#dashboard?focus=progress')
    expect(focusSpy).toHaveBeenCalledWith('progress')
    expect(globalUtilityPanel()).toBeNull()

    // Direct helper works across pages too.
    setPage('budgets')
    selectDashboardFocusGlobal('spending')
    expect(useAppState().page).toBe('dashboard')
    expect(window.location.hash).toBe('#dashboard?focus=spending')
    expect(focusSpy).toHaveBeenCalledWith('spending')
  })

  it('closes an open panel when the user navigates to another page or opens the phone drawer', () => {
    stubViewport(true)
    setPage('accounts')
    const host = document.createElement('div')
    document.body.append(host)

    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions variant="strip" />
            <GlobalUtilityHost />
          </>
        ),
        host
      )
    )

    const searchBtn = host.querySelector('[data-test-id="global-search"]') as HTMLButtonElement
    searchBtn.click()
    expect(globalUtilityPanel()).toBe('search')

    // Navigating closes the panel.
    setPage('budgets')
    expect(globalUtilityPanel()).toBeNull()

    // Re-opening and sliding open the phone drawer also closes the panel.
    searchBtn.click()
    expect(globalUtilityPanel()).toBe('search')
    setSidebarCollapsed(false)
    expect(globalUtilityPanel()).toBeNull()
  })
})
