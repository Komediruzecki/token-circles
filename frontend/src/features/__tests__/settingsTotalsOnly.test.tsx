/**
 * Settings on a profile shared with the person as totals only. About this space and the record
 * exports say why they stay with the owner and offer the person's own profile, instead of asking
 * for what the Worker refuses: About this space used to read the profile's import logs, get the
 * refusal and say "Couldn't load your answers. Reload the page to try again.", which no reload
 * fixes. Cloud mode only: local-first has no households. Invented names.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setSettingsTab } from '../../core/settingsStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { urlOf } from './dashboardFixtures'
import type { Profile } from '../../types/models'

const profile = (fields: { id: number; name: string; visibility?: string; is_owner: boolean }) =>
  ({ created_at: '2026-01-01T00:00:00.000Z', ...fields }) as unknown as Profile
const OWN = profile({ id: 1, name: 'Sam Sample', is_owner: true })
const SHARED = profile({
  id: 2,
  name: 'Robin Sample',
  visibility: 'household_summary',
  is_owner: false,
})

/** The reads Settings makes that the Worker refuses on such a profile. */
const REFUSED = ['/api/settings', '/api/import-logs', '/api/categories']

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let requested: string[] = []

function totalsOnlyWorker(input: RequestInfo | URL): Promise<Response> {
  const path = urlOf(input).pathname
  requested.push(path)
  if (REFUSED.includes(path))
    return Promise.resolve(json({ error: HOUSEHOLD_ACCESS.summaryOnly, code: SUMMARY_ONLY }, 403))
  if (path === '/api/auth/me')
    return Promise.resolve(json({ id: 1, username: 'sam', role: 'user' }))
  if (path === '/api/profiles') return Promise.resolve(json([OWN, SHARED]))
  return Promise.resolve(json([]))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../Settings')
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '2')
  localStorage.setItem('selectedProfileIds', '[2]')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  requested = []
  setProfiles([OWN, SHARED])
  setCurrentProfile(SHARED)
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
  vi.stubGlobal('fetch', vi.fn(totalsOnlyWorker))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  setCurrentProfile(null)
  vi.unstubAllGlobals()
  localStorage.clear()
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

async function openSettings(tab: 'general' | 'data'): Promise<void> {
  setPage('settings')
  setSettingsTab(tab)
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
}

describe('Settings on a profile shared as totals only', () => {
  it('says the answers in About this space stay with the owner, and offers Sam their own profile', async () => {
    await openSettings('general')
    await vi.waitFor(() => {
      expect(byTestId('about-space-totals-only')).not.toBeNull()
    })

    expect(byTestId('about-space-totals-only')!.textContent).toContain(
      'The owner shares totals only for this profile, so its answers stay with them.'
    )
    expect(byTestId('about-space-totals-only-switch')!.textContent).toBe('Switch to Sam Sample')
    expect(host.textContent).not.toContain("Your answers didn't load")
    expect(host.textContent).not.toContain(HOUSEHOLD_ACCESS.summaryOnly)
    // Nothing asks for the answers' records, which the Worker refuses on this profile.
    expect(requested).not.toContain('/api/import-logs')
  })

  it('keeps the record exports with the owner, and offers Sam their own profile', async () => {
    await openSettings('data')
    await vi.waitFor(() => {
      expect(byTestId('export-totals-only')).not.toBeNull()
    })

    expect(byTestId('export-totals-only')!.textContent).toContain(SHARED_PROFILE.totalsOnly)
    expect(byTestId('export-totals-only-switch')!.textContent).toBe('Switch to Sam Sample')
    expect(host.textContent).not.toContain('Transactions (CSV)')
    expect(host.textContent).not.toContain(HOUSEHOLD_ACCESS.summaryOnly)

    const select = host.querySelector<HTMLSelectElement>('#danger-profile-select')!
    const labels = Array.from(select.options).map((o) => o.textContent?.trim())
    expect(labels).toEqual(['Sam Sample'])
    const deleteProfileBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Delete profile'
    )
    expect(deleteProfileBtn?.disabled).toBe(true)
  })
})
