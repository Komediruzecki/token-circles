import { readFileSync } from 'node:fs'
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  setCurrentProfile,
  setPage,
  setProfiles,
  setSidebarCollapsed,
  useAppState,
} from '../../../core/appStore'
import {
  closeGlobalUtilityPanel,
  globalUnreadActivity,
  globalUtilityPanel,
  openGlobalUtilityPanel,
  registerDashboardFocusHandler,
  resetGlobalUtilityStoreForTests,
  selectDashboardFocusGlobal,
  setGlobalUnreadActivity,
  setGlobalUtilityHostMounted,
} from '../../../core/globalUtilityStore'
import { addToast, removeToast, toasts } from '../../../core/toastStore'
import { resetRailStateForTests } from '../../OrbitRail/railState'
import { GlobalHeaderActions } from '../GlobalHeaderActions'
import { GlobalUtilityHost } from '../GlobalUtilityHost'
import type { GlobalHouseholdActions } from '../ProfilePanel'

vi.mock('../../../features/dashboardRedesign/activityStore', () => ({
  getUnreadActivityCount: () => 2,
  refreshActivityFeeds: () => Promise.resolve(),
  resetActivityStore: () => {},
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
  setProfiles([])
  setCurrentProfile(null)
  setSidebarCollapsed(true)
  window.history.replaceState(null, '', '#dashboard')
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  setProfiles([])
  setCurrentProfile(null)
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

  it('keeps no circle round it once it has opened: it would cut off the sheet a row opens', () => {
    for (const css of [
      readFileSync('src/components/GlobalUtility/GlobalUtilityHost.module.css', 'utf8'),
      readFileSync('src/features/dashboardRedesign/HeaderPanel.module.css', 'utf8'),
    ]) {
      const reveal = css.slice(css.indexOf('anelReveal var('), css.indexOf('anelFadeIn var('))
      expect(reveal).toMatch(/\bbackwards,/)
      expect(reveal).not.toMatch(/\b(?:both|forwards)\b/)
    }
  })

  it('leaves Escape to what is open over it: a menu of a row, or a sheet', () => {
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <GlobalUtilityHost />, host))
    openGlobalUtilityPanel('activity')
    const escape = () =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    for (const over of [{ role: 'menu' }, { role: 'dialog', 'aria-modal': 'true' }]) {
      const open = document.createElement('div')
      for (const [name, value] of Object.entries(over)) open.setAttribute(name, value)
      host.querySelector('[data-test-id="mock-activity-panel"]')!.append(open)
      escape()
      expect(globalUtilityPanel()).toBe('activity')
      open.remove()
    }
    escape()
    expect(globalUtilityPanel()).toBeNull()
  })

  it('holds back a badge while Activity is open, and not what answers a press', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(render(() => <GlobalUtilityHost />, host))
    openGlobalUtilityPanel('activity', null)
    expect(host.querySelector('[data-test-id="dashboard-panel-activity"]')).not.toBeNull()

    addToast('Badge unlocked: One month.', 'success', { waits: true })
    addToast('You joined River View.', 'success')
    const said = () => toasts().map((toast) => toast.message)
    expect(said()).toEqual(['You joined River View.'])

    closeGlobalUtilityPanel(false)
    await vi.waitFor(() => {
      expect(said()).toEqual(['You joined River View.', 'Badge unlocked: One month.'])
    })
    for (const toast of toasts()) removeToast(toast.id)
  })

  it('renders strip-profile-btn only in the phone strip with active initial or user icon fallback', () => {
    setGlobalUtilityHostMounted(true)
    const host = document.createElement('div')
    document.body.append(host)

    // Desktop: never renders strip-profile-btn on header or fallback variants.
    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions variant="fallback" />
            <GlobalHeaderActions page="dashboard" />
            <GlobalHeaderActions variant="strip" />
          </>
        ),
        host
      )
    )
    expect(host.querySelector('[data-test-id="strip-profile-btn"]')).toBeNull()

    // Phone strip: renders fallback user SVG when no profile name exists, then uppercase initial.
    while (disposers.length) disposers.pop()?.()
    host.innerHTML = ''
    stubViewport(true)

    disposers.push(render(() => <GlobalHeaderActions variant="strip" />, host))
    const profileBtn = host.querySelector('[data-test-id="strip-profile-btn"]') as HTMLButtonElement
    expect(profileBtn).not.toBeNull()
    expect(profileBtn.getAttribute('aria-label')).toBe('Profiles')
    expect(profileBtn.querySelector('svg')).not.toBeNull()
    expect(host.querySelector('[data-test-id="profile-dropdown-btn"]')).toBeNull()
    expect(host.querySelector('#rail-household')).toBeNull()

    const alice = { id: 1, name: 'alice', currency: 'EUR', created_at: '' }
    const bob = { id: 2, name: 'Bob', currency: 'EUR', created_at: '' }
    setProfiles([alice, bob])
    setCurrentProfile(alice)
    expect(profileBtn.textContent?.trim()).toBe('A')
    expect(profileBtn.getAttribute('aria-label')).toBe('Profile: alice')

    setCurrentProfile(bob)
    expect(profileBtn.textContent?.trim()).toBe('B')
    expect(profileBtn.getAttribute('aria-label')).toBe('Profile: Bob')
  })

  it('hosts ProfilePanel with switching, multi-select commit on close, and signed-in account actions', () => {
    stubViewport(true)
    const alice = { id: 1, name: 'Alice', currency: 'EUR', created_at: '' }
    const bob = { id: 2, name: 'Bob', currency: 'EUR', created_at: '' }
    setProfiles([alice, bob])
    setCurrentProfile(alice)

    const [selectedIds, setSelectedIds] = createSignal<number[]>([1])
    const [currentId, setCurrentId] = createSignal<number | undefined>(1)
    const onSelectProfile = vi.fn((id: number) => {
      setCurrentId(id)
      setSelectedIds([id])
    })
    const onApplySelection = vi.fn()
    const onCreateProfile = vi.fn()
    const onLogin = vi.fn()
    const onManageAccount = vi.fn()
    const onLogout = vi.fn()

    const household: GlobalHouseholdActions = {
      profiles: () => [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ],
      selectedIds,
      currentId,
      signedIn: () => true,
      onToggleProfile: (id) => {
        setSelectedIds((prev) => {
          if (prev.includes(id)) return prev.length > 1 ? prev.filter((x) => x !== id) : prev
          return [...prev, id]
        })
      },
      onSelectProfile,
      onApplySelection,
      onCreateProfile,
      onLogin,
      onManageAccount,
      onLogout,
    }

    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions variant="strip" />
            <GlobalUtilityHost household={household} />
          </>
        ),
        host
      )
    )

    const profileBtn = host.querySelector('[data-test-id="strip-profile-btn"]') as HTMLButtonElement
    profileBtn.click()
    expect(globalUtilityPanel()).toBe('profile')

    const panel = host.querySelector('[data-test-id="dashboard-panel-profile"]') as HTMLElement
    expect(panel).not.toBeNull()
    expect(panel.querySelector('[data-test-id="profile-panel-count"]')?.textContent).toBe(
      '1 of 2 selected'
    )

    const aliceCheck = panel.querySelector('input[aria-label="Include Alice"]') as HTMLInputElement
    const bobCheck = panel.querySelector('input[aria-label="Include Bob"]') as HTMLInputElement
    expect(aliceCheck.checked).toBe(true)
    expect(aliceCheck.disabled).toBe(true)
    expect(bobCheck.checked).toBe(false)
    expect(bobCheck.disabled).toBe(false)

    // Toggle Bob on, then close via Close button -> commits selection once.
    bobCheck.click()
    expect(panel.querySelector('[data-test-id="profile-panel-count"]')?.textContent).toBe(
      '2 of 2 selected'
    )
    expect(aliceCheck.disabled).toBe(false)
    expect(onApplySelection).not.toHaveBeenCalled()
    ;(panel.querySelector('button[aria-label="Close Profiles"]') as HTMLButtonElement).click()
    expect(globalUtilityPanel()).toBeNull()
    expect(onApplySelection).toHaveBeenCalledTimes(1)

    // Re-open, toggle Bob off, press Escape -> commits again.
    profileBtn.click()
    const bobCheck2 = host.querySelector('input[aria-label="Include Bob"]') as HTMLInputElement
    bobCheck2.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(globalUtilityPanel()).toBeNull()
    expect(onApplySelection).toHaveBeenCalledTimes(2)

    // Re-open without changes and switch to Search -> no redundant commit.
    profileBtn.click()
    ;(host.querySelector('[data-global-utility="search"]') as HTMLButtonElement).click()
    expect(globalUtilityPanel()).toBe('search')
    expect(onApplySelection).toHaveBeenCalledTimes(2)

    // Re-open, toggle Bob on, navigate to another page -> closes and commits.
    profileBtn.click()
    ;(host.querySelector('input[aria-label="Include Bob"]') as HTMLInputElement).click()
    setPage('budgets')
    expect(globalUtilityPanel()).toBeNull()
    expect(onApplySelection).toHaveBeenCalledTimes(3)

    // Clicking a profile row sets it as primary and closes without calling onApplySelection.
    profileBtn.click()
    const bobPick = host.querySelector('[data-profile-id="2"] button') as HTMLButtonElement
    bobPick.click()
    expect(onSelectProfile).toHaveBeenCalledWith(2)
    expect(globalUtilityPanel()).toBeNull()
    expect(onApplySelection).toHaveBeenCalledTimes(3)

    // Create Profile, Manage Account, and Logout actions close the panel and fire callbacks.
    profileBtn.click()
    ;(host.querySelector('[data-test-id="profile-panel-create"]') as HTMLButtonElement).click()
    expect(globalUtilityPanel()).toBeNull()
    expect(onCreateProfile).toHaveBeenCalledTimes(1)

    profileBtn.click()
    ;(
      host.querySelector('[data-test-id="profile-panel-manage-account"]') as HTMLButtonElement
    ).click()
    expect(globalUtilityPanel()).toBeNull()
    // Settings, Account: a signed-in account is never asked to sign in.
    expect(onManageAccount).toHaveBeenCalledTimes(1)
    expect(onLogin).not.toHaveBeenCalled()

    profileBtn.click()
    ;(host.querySelector('[data-test-id="profile-panel-logout"]') as HTMLButtonElement).click()
    expect(globalUtilityPanel()).toBeNull()
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('shows local-only, example-data, and empty-profiles Sign In states in ProfilePanel', () => {
    stubViewport(true)
    const [profiles, setLocalProfiles] = createSignal<{ id: number; name: string }[]>([
      { id: 1, name: 'Personal' },
    ])
    const onLogin = vi.fn()
    const household: GlobalHouseholdActions = {
      profiles,
      selectedIds: () => (profiles().length ? [profiles()[0].id] : []),
      currentId: () => profiles()[0]?.id,
      signedIn: () => false,
      onToggleProfile: () => {},
      onSelectProfile: () => {},
      onApplySelection: () => {},
      onCreateProfile: () => {},
      onLogin,
      onManageAccount: () => undefined,
      onLogout: () => {},
    }

    const host = document.createElement('div')
    document.body.append(host)
    disposers.push(
      render(
        () => (
          <>
            <GlobalHeaderActions variant="strip" />
            <GlobalUtilityHost household={household} />
          </>
        ),
        host
      )
    )

    const profileBtn = host.querySelector('[data-test-id="strip-profile-btn"]') as HTMLButtonElement
    profileBtn.click()
    expect(host.querySelector('[data-test-id="profile-panel-auth-status"]')?.textContent).toBe(
      'This browser only'
    )
    expect(host.querySelector('[data-test-id="profile-panel-logout"]')).toBeNull()

    setLocalProfiles([{ id: 1, name: 'Example High Income' }])
    expect(host.querySelector('[data-test-id="profile-panel-auth-status"]')?.textContent).toBe(
      'Example data'
    )
    ;(host.querySelector('[data-test-id="profile-panel-sign-in"]') as HTMLButtonElement).click()
    expect(onLogin).toHaveBeenCalledTimes(1)
    expect(globalUtilityPanel()).toBeNull()

    // No profiles state still exposes Sign In cleanly.
    setLocalProfiles([])
    profileBtn.click()
    expect(host.querySelector('[data-test-id="profile-panel-count"]')?.textContent).toBe(
      'No profiles'
    )
    ;(host.querySelector('[data-test-id="profile-panel-sign-in"]') as HTMLButtonElement).click()
    expect(onLogin).toHaveBeenCalledTimes(2)
  })

  it('returns focus to the replacement trigger when the original trigger disconnects before close', () => {
    setPage('dashboard')
    const host = document.createElement('div')
    document.body.append(host)

    const [useStrip, setUseStrip] = createSignal(false)
    disposers.push(
      render(
        () => (
          <>
            {useStrip() ? (
              <button
                type="button"
                data-global-utility="search"
                data-test-id="replacement-search-trigger"
              >
                Search (strip)
              </button>
            ) : (
              <GlobalHeaderActions page="dashboard" />
            )}
            <GlobalUtilityHost />
          </>
        ),
        host
      )
    )

    const desktopTrigger = host.querySelector(
      '[data-test-id="dashboard-search"]'
    ) as HTMLButtonElement
    desktopTrigger.click()
    expect(globalUtilityPanel()).toBe('search')

    // Swap out the original trigger (as happens when crossing the 768 px responsive breakpoint).
    setUseStrip(true)
    expect(desktopTrigger.isConnected).toBe(false)
    const replacement = host.querySelector(
      '[data-test-id="replacement-search-trigger"]'
    ) as HTMLButtonElement
    expect(replacement).not.toBeNull()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(globalUtilityPanel()).toBeNull()
    expect(document.activeElement).toBe(replacement)
  })
})
