/**
 * The write gate around the pages, on a profile its owner shares with the person as View only or
 * Totals only (components/WriteGate.tsx): the profile menu says which, a records page shows its
 * records under the reason, Import says why it is closed, and every way into a quick entry (the add
 * button, Ctrl/Cmd+K, Ctrl/Cmd+Shift+T, N and T) answers with the reason and the person's own
 * profile instead of opening an entry the Worker would refuse to save.
 *
 * The real App runs in cloud mode against a stand-in Worker that answers as it does for such a
 * household: the person's own profile, one shared with them as View only and one as Totals only.
 * The pages are stand-ins: what is under test is the host around them. Local-first has no
 * households, so a local profile is always its person's own (core/__tests__/profileAccess.test.ts).
 * Every name is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS } from '../../../shared/householdAccess'
import { onboardingDecided } from '../../tests/onboarding-decided'
import {
  setCurrentProfile,
  setIsProfileModalOpen,
  setIsQuickAddOpen,
  setPage,
  setProfiles,
  setShowDropdown,
  useAppState,
} from '../core/appStore'
import { ORBIT_ADD_BUTTON_ID } from '../core/orbitAdd'
import { requestProfileSwitch } from '../core/profileAccess'
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { removeToast, toasts } from '../core/toastStore'
import { urlOf } from '../features/__tests__/dashboardFixtures'

// Stand-in pages: the host around them is under test, and each real page costs a lot to load.
vi.mock('../router', () => ({
  pages: {
    dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p>,
    transactions: () => <p data-test-id="stub-transactions">Every transaction</p>,
    import: () => <p data-test-id="stub-import">Choose a file</p>,
    settings: () => <p data-test-id="stub-settings">Settings</p>,
  },
}))

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const OWN = 1
const VIEW_ONLY = 2
const TOTALS_ONLY = 3
const PROFILES = [
  { id: OWN, name: 'Sam Sample', created_at: CREATED_AT, is_owner: 1, visibility: 'private' },
  {
    id: VIEW_ONLY,
    name: 'Robin Sample',
    created_at: CREATED_AT,
    is_owner: 0,
    visibility: 'household_view',
    household_id: 9,
    household_name: 'Elm Sample House',
  },
  {
    id: TOTALS_ONLY,
    name: 'Kim Sample',
    created_at: CREATED_AT,
    is_owner: 0,
    visibility: 'household_summary',
    household_id: 9,
    household_name: 'Elm Sample House',
  },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function workerStandIn() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    if (path === '/api/auth/me') return json({ id: 1, username: 'sam', role: 'user' })
    if (path === '/api/profiles') return json(PROFILES)
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    return json([])
  }
}

const state = useAppState()
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
}
const quickAddButton = () =>
  document.querySelector<HTMLButtonElement>('button[aria-label="Quick add entry"]')
/** Whether a quick entry is open: each stays mounted while shut, and is modal only when open. */
const guidedOpen = () =>
  document
    .querySelector('[role="dialog"][aria-label="Add transaction"]')
    ?.getAttribute('aria-modal') === 'true'
const lastToast = () => toasts().at(-1)
const press = (init: KeyboardEventInit) => {
  document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../App')
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  setShowDropdown(false)
  setIsProfileModalOpen(false)
  setIsQuickAddOpen(false)
  setProfiles([])
  setCurrentProfile(null)
  for (const toast of toasts()) removeToast(toast.id)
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
  vi.stubGlobal('fetch', vi.fn(workerStandIn()))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setPage('dashboard')
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The App, signed in as Sam, on the given profile. */
async function mountOn(profileId: number) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  localStorage.setItem('currentProfileId', String(profileId))
  localStorage.setItem('selectedProfileIds', JSON.stringify([profileId]))
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  // The whole App starts here: a second is too short for it while every test file runs at once.
  await vi.waitFor(
    () => {
      expect(state.currentProfile?.id).toBe(profileId)
      expect(byTestId('profile-dropdown-btn')).not.toBeNull()
    },
    { timeout: 10_000 }
  )
  await settle()
}

describe('a profile shared as View only', () => {
  it('shows a records page under the reason, with the person own profile one press away', async () => {
    await mountOn(VIEW_ONLY)
    setPage('transactions')
    await settle()

    expect(byTestId('stub-transactions')).not.toBeNull()
    const banner = byTestId('view-only-banner')
    expect(banner).not.toBeNull()
    expect(banner!.textContent).toContain(SHARED_PROFILE.viewOnly)
    expect(byTestId('view-only-switch')!.textContent).toBe('Switch to Sam Sample')
  })

  it('switches to the person own profile, where the banner goes', async () => {
    await mountOn(VIEW_ONLY)
    setPage('transactions')
    await settle()

    byTestId('view-only-switch')!.click()
    await settle()

    expect(state.currentProfile?.id).toBe(OWN)
    expect(byTestId('view-only-banner')).toBeNull()
    expect(byTestId('stub-transactions')).not.toBeNull()
  })

  it('says why Import is closed instead of offering a file to add', async () => {
    await mountOn(VIEW_ONLY)
    setPage('import')
    await settle()

    expect(byTestId('stub-import')).toBeNull()
    const page = byTestId('read-only-page')
    expect(page).not.toBeNull()
    expect(page!.textContent).toContain('View only for Robin Sample')
    expect(page!.textContent).toContain(SHARED_PROFILE.viewOnly)
    expect(page!.textContent).toContain('An import adds records')
    expect(byTestId('read-only-switch')!.textContent).toBe('Switch to Sam Sample')
  })

  it('leaves the Dashboard and Settings without the banner', async () => {
    await mountOn(VIEW_ONLY)
    for (const name of ['dashboard', 'settings'] as const) {
      setPage(name)
      await settle()
      expect(byTestId(`stub-${name}`)).not.toBeNull()
      expect(byTestId('view-only-banner')).toBeNull()
    }
  })

  it('marks the profile as view only in the profile menu', async () => {
    await mountOn(VIEW_ONLY)
    byTestId('profile-dropdown-btn')!.click()
    await settle()

    const row = (id: number) => document.querySelector<HTMLElement>(`[data-profile-id="${id}"]`)!
    expect(
      row(VIEW_ONLY).querySelector('[data-test-id="profile-view-only-tag"]')!.textContent
    ).toBe('view only')
    expect(row(VIEW_ONLY).querySelector('[data-test-id="profile-totals-only-tag"]')).toBeNull()
    expect(row(TOTALS_ONLY).querySelector('[data-test-id="profile-view-only-tag"]')).toBeNull()
    expect(row(OWN).querySelector('[data-test-id="profile-view-only-tag"]')).toBeNull()
  })

  it('answers the add button with the reason and a way back, and opens no entry', async () => {
    await mountOn(VIEW_ONLY)
    const button = quickAddButton()!
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.title).toBe(HOUSEHOLD_ACCESS.viewOnly)

    button.click()
    await settle()

    expect(guidedOpen()).toBe(false)
    expect(lastToast()?.message).toBe(HOUSEHOLD_ACCESS.viewOnly)
    expect(lastToast()?.action?.label).toBe('Switch to Sam Sample')

    lastToast()!.action!.onClick()
    await settle()
    expect(state.currentProfile?.id).toBe(OWN)
  })

  it('answers Ctrl+K and Ctrl+Shift+T the same way, with no command bar', async () => {
    await mountOn(VIEW_ONLY)
    for (const init of [
      { key: 'k', ctrlKey: true },
      { key: 'K', metaKey: true },
      { key: 'T', ctrlKey: true, shiftKey: true },
    ]) {
      for (const toast of toasts()) removeToast(toast.id)
      press(init)
      await settle()
      expect(state.isQuickAddOpen).toBe(false)
      expect(lastToast()?.message).toBe(HOUSEHOLD_ACCESS.viewOnly)
    }
  })

  it('shuts a quick entry left open on the profile before', async () => {
    await mountOn(OWN)
    press({ key: 'k', ctrlKey: true })
    await settle()
    expect(state.isQuickAddOpen).toBe(true)

    requestProfileSwitch(VIEW_ONLY)
    await settle()

    expect(state.currentProfile?.id).toBe(VIEW_ONLY)
    expect(state.isQuickAddOpen).toBe(false)
  })
})

describe('a profile shared as Totals only', () => {
  it('answers the add button with its own reason and a way back', async () => {
    await mountOn(TOTALS_ONLY)
    const button = quickAddButton()!
    expect(button.getAttribute('aria-disabled')).toBe('true')

    button.click()
    await settle()

    expect(guidedOpen()).toBe(false)
    expect(lastToast()?.message).toBe(HOUSEHOLD_ACCESS.totalsOnly)
    expect(lastToast()?.action?.label).toBe('Switch to Sam Sample')
  })

  it('answers Ctrl+K with the reason, with no command bar', async () => {
    await mountOn(TOTALS_ONLY)
    press({ key: 'k', ctrlKey: true })
    await settle()
    expect(state.isQuickAddOpen).toBe(false)
    expect(lastToast()?.message).toBe(HOUSEHOLD_ACCESS.totalsOnly)
  })
})

describe('the person own profile', () => {
  it('opens the quick entries from the add button and Ctrl+K, with no banner or notice', async () => {
    await mountOn(OWN)
    setPage('transactions')
    await settle()
    expect(byTestId('view-only-banner')).toBeNull()

    const button = await vi.waitFor(() => {
      const el = document.getElementById(ORBIT_ADD_BUTTON_ID) as HTMLButtonElement | null
      expect(el).not.toBeNull()
      return el!
    })
    expect(button.getAttribute('aria-disabled')).toBeNull()
    button.click()
    // The sheet is a chunk of its own (App.tsx): opened before its code is in, it mounts once it is.
    await vi.waitFor(() => {
      expect(guidedOpen()).toBe(true)
    })

    press({ key: 'k', ctrlKey: true })
    await settle()
    expect(state.isQuickAddOpen).toBe(true)
    expect(toasts().some((toast) => toast.channel === 'read-only')).toBe(false)
  })
})

describe('add fan and single-key shortcuts on a View only profile', () => {
  it('draws no add fan on a View only profile, and answers N and T with the reason', async () => {
    await mountOn(VIEW_ONLY)

    expect(document.getElementById(ORBIT_ADD_BUTTON_ID)).toBeNull()
    expect(quickAddButton()!.getAttribute('aria-disabled')).toBe('true')

    for (const key of ['n', 't']) {
      for (const toast of toasts()) removeToast(toast.id)
      press({ key })
      await settle()
      expect(guidedOpen()).toBe(false)
      expect(lastToast()?.message).toBe(HOUSEHOLD_ACCESS.viewOnly)
    }
  })
})
