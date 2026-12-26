/**
 * A records page on a profile shared as totals only says why it is empty and offers the person's
 * own profile, and a page that fails never shows the raw error.
 *
 * maff's report: on a profile another member shares as summary only, the page was replaced by
 * "Page Error" over the raw API sentence, with only a Reload button. The real App runs here, in
 * cloud mode against a stand-in Worker that answers as it does for such a household: the person's
 * own profile, and a profile shared with them as totals only. The pages are stand-ins: what is
 * under test is the page host around them. (Local-first has no households: a local profile is
 * always its person's own, so there is no totals-only page to show there.)
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../shared/householdAccess'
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
import { SHARED_PROFILE } from '../core/sharedProfile.messages'
import { urlOf } from '../features/__tests__/dashboardFixtures'

const pageThrows = vi.hoisted(() => ({ error: null as unknown }))

// Stand-in pages: the host around them is under test, and each real page costs a lot to load.
vi.mock('../router', async () => {
  const { ApiError } = await import('../core/apiError')
  return {
    pages: {
      dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p>,
      transactions: () => <p data-test-id="stub-transactions">Every transaction</p>,
      progress: () => <p data-test-id="stub-progress">Every badge</p>,
      settings: () => {
        if (pageThrows.error) throw pageThrows.error
        return <p data-test-id="stub-settings">Settings</p>
      },
      analytics: () => {
        throw new ApiError(500, 'D1_ERROR: no such column: amount_sample')
      },
    },
  }
})

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const PROFILES = [
  { id: 1, name: 'Sam Sample', created_at: CREATED_AT, is_owner: 1, visibility: 'private' },
  {
    id: 2,
    name: 'Robin Sample',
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

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../App')
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  pageThrows.error = null
  setShowDropdown(false)
  setIsProfileModalOpen(false)
  setIsQuickAddOpen(false)
  setProfiles([])
  setCurrentProfile(null)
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

/** The App, signed in as Sam, on Robin's profile, which Robin shares with Sam as totals only. */
async function mountOnSharedProfile() {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  localStorage.setItem('currentProfileId', '2')
  localStorage.setItem('selectedProfileIds', JSON.stringify([2]))
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  await vi.waitFor(() => {
    expect(state.currentProfile?.id).toBe(2)
    expect(byTestId('profile-dropdown-btn')).not.toBeNull()
  })
  await settle()
}

describe('a records page on a profile shared as totals only', () => {
  it('says why it is empty and offers the person their own profile', async () => {
    await mountOnSharedProfile()
    setPage('transactions')
    await settle()

    const page = byTestId('totals-only-page')
    expect(page).not.toBeNull()
    expect(page!.textContent).toContain('Totals only for Robin Sample')
    expect(page!.textContent).toContain(SHARED_PROFILE.totalsOnly)
    expect(byTestId('stub-transactions')).toBeNull()
    expect(document.body.textContent).not.toContain('Summary-only')
    expect(document.body.textContent).not.toContain('Page Error')
    expect(byTestId('totals-only-switch')!.textContent).toBe('Switch to Sam Sample')
  })

  it('switches to the person own profile and shows the page there', async () => {
    await mountOnSharedProfile()
    setPage('transactions')
    await settle()

    byTestId('totals-only-switch')!.click()
    await settle()

    expect(state.currentProfile?.id).toBe(1)
    expect(localStorage.getItem('currentProfileId')).toBe('1')
    expect(byTestId('totals-only-page')).toBeNull()
    expect(byTestId('stub-transactions')).not.toBeNull()
  })

  it('says the same on Progress, whose badges and circles are worked out from the records', async () => {
    await mountOnSharedProfile()
    setPage('progress')
    await settle()

    expect(byTestId('totals-only-page')).not.toBeNull()
    expect(byTestId('stub-progress')).toBeNull()
    expect(byTestId('totals-only-switch')!.textContent).toBe('Switch to Sam Sample')
  })

  it('leaves the Dashboard to show the profile totals', async () => {
    await mountOnSharedProfile()
    setPage('dashboard')
    await settle()
    expect(byTestId('totals-only-page')).toBeNull()
    expect(byTestId('stub-dashboard')).not.toBeNull()
  })

  it('marks the profile as totals only in the profile menu', async () => {
    await mountOnSharedProfile()
    byTestId('profile-dropdown-btn')!.click()
    await settle()

    const row = (id: number) => document.querySelector<HTMLElement>(`[data-profile-id="${id}"]`)!
    expect(row(2).querySelector('[data-test-id="profile-totals-only-tag"]')!.textContent).toBe(
      'totals only'
    )
    expect(row(1).querySelector('[data-test-id="profile-totals-only-tag"]')).toBeNull()
  })
})

describe('a page that fails', () => {
  it('shows plain words and Try again, never the raw error', async () => {
    await mountOnSharedProfile()
    setPage('analytics')
    await settle()

    const failure = byTestId('page-failure')
    expect(failure).not.toBeNull()
    expect(failure!.textContent).toContain("This page didn't load")
    expect(failure!.textContent).toContain("This didn't load. Try again in a moment.")
    expect(document.body.textContent).not.toContain('D1_ERROR')
    expect(document.body.textContent).not.toContain('ApiError')
    expect(byTestId('page-failure-retry')).not.toBeNull()
  })

  it('shows the totals-only page for a refusal from any page, never the API sentence', async () => {
    const { ApiError } = await import('../core/apiError')
    pageThrows.error = Object.assign(new ApiError(403, HOUSEHOLD_ACCESS.summaryOnly), {
      code: SUMMARY_ONLY,
    })
    await mountOnSharedProfile()
    setPage('settings')
    await settle()

    expect(byTestId('totals-only-page')).not.toBeNull()
    expect(document.body.textContent).not.toContain(HOUSEHOLD_ACCESS.summaryOnly)

    // Once on the person's own profile the page reads again, and loads.
    pageThrows.error = null
    byTestId('totals-only-switch')!.click()
    await settle()
    expect(byTestId('totals-only-page')).toBeNull()
    expect(byTestId('stub-settings')).not.toBeNull()
  })
})
