/**
 * Settings on a profile shared with the person as View only. About this space shows the owner's
 * answers with every field disabled, says why, and offers the person's own profile: a save there
 * would be refused (worker/src/profile.ts, VIEW_ONLY_REFUSAL). The record exports stay offered,
 * since they only read. Cloud mode only: local-first has no households. Invented names.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setSettingsTab } from '../../core/settingsStore'
import { urlOf } from './dashboardFixtures'
import type { Profile } from '../../types/models'

const profile = (fields: { id: number; name: string; visibility?: string; is_owner: boolean }) =>
  ({ created_at: '2026-01-01T00:00:00.000Z', ...fields }) as unknown as Profile
const OWN = profile({ id: 1, name: 'Sam Sample', is_owner: true })
const VIEW_ONLY = profile({
  id: 2,
  name: 'Robin Sample',
  visibility: 'household_view',
  is_owner: false,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function viewOnlyWorker(input: RequestInfo | URL): Promise<Response> {
  const path = urlOf(input).pathname
  if (path === '/api/auth/me')
    return Promise.resolve(json({ id: 1, username: 'sam', role: 'user' }))
  if (path === '/api/profiles') return Promise.resolve(json([OWN, VIEW_ONLY]))
  if (path === '/api/settings') return Promise.resolve(json({ currency: 'EUR' }))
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
  setProfiles([OWN, VIEW_ONLY])
  setCurrentProfile(VIEW_ONLY)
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
  vi.stubGlobal('fetch', vi.fn(viewOnlyWorker))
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

async function openSettings(tab: 'general' | 'exports'): Promise<void> {
  setPage('settings')
  setSettingsTab(tab)
  const { default: Settings } = await import('../Settings')
  dispose = render(() => <Settings />, host)
}

describe('Settings on a profile shared as View only', () => {
  it('shows the answers in About this space with no field to change, says why, and offers Sam their own profile', async () => {
    await openSettings('general')
    await vi.waitFor(() => {
      expect(byTestId('about-space-view-only')).not.toBeNull()
    })
    const card = byTestId('settings-about-space')!
    await vi.waitFor(() => {
      expect(
        card.querySelectorAll('input, button:not([data-test-id$="-switch"])').length
      ).toBeGreaterThan(0)
    })

    expect(byTestId('about-space-view-only')!.textContent).toContain(
      'The owner shares this profile as View only, so its answers are theirs to change.'
    )
    expect(byTestId('about-space-view-only-switch')!.textContent).toBe('Switch to Sam Sample')
    // The card's info tip opens an explanation and changes nothing, so it stays pressable.
    const open = Array.from(
      card.querySelectorAll<HTMLElement>('input, select, textarea, button')
    ).filter(
      (el) =>
        !el.matches(':disabled') &&
        !el.matches('[data-info-tip]') &&
        !el.closest('[data-test-id="about-space-view-only"]')
    )
    expect(open.map((el) => el.outerHTML.slice(0, 80))).toEqual([])
  })

  it('keeps the record exports, which only read', async () => {
    await openSettings('exports')
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Transactions (CSV)')
    })
    expect(byTestId('export-totals-only')).toBeNull()
  })

  it('omits the shared View only profile from Danger Zone and keeps Delete Profile disabled', async () => {
    await openSettings('exports')
    const select = await vi.waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('#danger-profile-select')
      expect(el).not.toBeNull()
      return el!
    })
    const labels = Array.from(select.options).map((o) => o.textContent?.trim())
    expect(labels).toEqual(['Sam Sample'])
    const deleteProfileBtn = Array.from(host.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Delete Profile'
    )
    expect(deleteProfileBtn?.disabled).toBe(true)
  })
})

describe('Settings on the person own profile', () => {
  it('leaves About this space open to change', async () => {
    setCurrentProfile(OWN)
    localStorage.setItem('currentProfileId', '1')
    await openSettings('general')
    const card = await vi.waitFor(() => {
      const el = byTestId('settings-about-space')
      expect(el?.querySelectorAll('input, button').length).toBeGreaterThan(0)
      return el!
    })
    expect(byTestId('about-space-view-only')).toBeNull()
    expect(card.querySelector('fieldset')!.disabled).toBe(false)
  })
})
