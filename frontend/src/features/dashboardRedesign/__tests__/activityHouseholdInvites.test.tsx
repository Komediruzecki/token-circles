/**
 * Activity panel integration for incoming cloud household invites:
 * - Surfaces pending invites in the bell feed even while viewing a totals-only profile.
 * - Supports inline Accept and Decline actions right inside the Activity panel.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'
import type * as ApiModule from '../../../core/api'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const mockTotalsOnly = vi.fn(() => true)
const mockApiHouseholdGet = vi.fn(async () => ({ alerts: [] }))

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  return { ...actual, unlocks: () => [], snapshot: () => null }
})

vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, activeIsTotalsOnly: () => mockTotalsOnly() }
})

vi.mock('../../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return { ...actual, apiHouseholdGet: () => mockApiHouseholdGet() }
})

import { api } from '../../../core/api'
import { removeToast, toasts } from '../../../core/toastStore'
import ActivityPanel from '../ActivityPanel'
import {
  getActivityItems,
  getUnreadActivityCount,
  refreshActivityFeeds,
  resetActivityStore,
  respondToHouseholdInvite,
} from '../activityStore'

let dispose: (() => void) | undefined
let incoming: Array<{
  id: number
  household_id: number
  household_name: string
  role: string
  invited_by_label: string
  expires_at: string
  created_at: string
}>
let calls: string[]
let joins: Array<Record<string, unknown>>

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  document.body.innerHTML = ''
  resetActivityStore()
  for (const t of toasts()) removeToast(t.id)
  mockTotalsOnly.mockReturnValue(true)
  calls = []
  joins = []
  incoming = [
    {
      id: 88,
      household_id: 12,
      household_name: 'River View',
      role: 'member',
      invited_by_label: 'Alex',
      expires_at: '2026-12-17 12:00:00',
      created_at: '2026-12-15 12:00:00',
    },
  ]

  vi.spyOn(api, 'getBills').mockResolvedValue([])
  vi.spyOn(api, 'getImportLogs').mockResolvedValue([])
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(raw, 'http://localhost')
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.pathname === '/api/households/invites/incoming' && method === 'GET') {
        return respond(incoming)
      }
      if (url.pathname === '/api/households/joins' && method === 'GET') {
        return respond(joins)
      }
      if (url.pathname === '/api/households/invites/88/accept' && method === 'POST') {
        calls.push('accept:88')
        incoming = []
        return respond({ ok: true, household_id: 12, role: 'member' })
      }
      if (url.pathname === '/api/households/invites/88/decline' && method === 'POST') {
        calls.push('decline:88')
        incoming = []
        return respond({ ok: true })
      }
      return respond({ error: 'not stubbed' }, 404)
    })
  )
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ActivityPanel incoming household invites', () => {
  it('shows unread household invites even on totals-only profiles and accepts inline', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="activity-section-household-invites"]')).toBeTruthy()
      const invites = host.querySelector('[data-test-id="activity-section-household-invites"]')
      expect(invites?.querySelector('h3')?.textContent).toBe('Household invites')
      expect(invites?.textContent).toContain('River View')
      expect(getUnreadActivityCount()).toBe(1)
    })

    host.querySelector<HTMLButtonElement>('[data-test-id="activity-invite-accept-88"]')!.click()
    await vi.waitFor(() => {
      expect(calls).toEqual(['accept:88'])
      expect(host.querySelector('[data-test-id="activity-section-household-invites"]')).toBeNull()
      expect(getUnreadActivityCount()).toBe(0)
    })
  })

  it('declines an incoming invite inline from the Activity panel', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} />, host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="activity-invite-decline-88"]')).toBeTruthy()
    })

    const decline = host.querySelector<HTMLButtonElement>(
      '[data-test-id="activity-invite-decline-88"]'
    )!
    decline.focus()
    decline.click()
    await vi.waitFor(() => {
      expect(calls).toEqual(['decline:88'])
      expect(host.querySelector('[data-test-id="activity-section-household-invites"]')).toBeNull()
    })
    // The row went with the button that had the focus: it is on the tabs, not lost to the page.
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(
        host.querySelector('[data-test-id="activity-filter-all"]')
      )
    })
  })

  it('ignores stale pre-decision refresh responses so accepted invites never resurrect', async () => {
    let releaseStaleRefresh: (() => void) | null = null
    let firstIncomingFetch = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, 'http://localhost')
        const method = (init?.method ?? 'GET').toUpperCase()
        if (url.pathname === '/api/households/invites/incoming' && method === 'GET') {
          if (firstIncomingFetch) {
            firstIncomingFetch = false
            const staleSnapshot = [...incoming]
            await new Promise<void>((resolve) => {
              releaseStaleRefresh = resolve
            })
            return respond(staleSnapshot)
          }
          return respond(incoming)
        }
        if (url.pathname === '/api/households/invites/88/accept' && method === 'POST') {
          incoming = []
          return respond({ ok: true, household_id: 12, role: 'member' })
        }
        return respond({ error: 'not stubbed' }, 404)
      })
    )

    const staleRefreshPromise = refreshActivityFeeds()
    await vi.waitFor(() => {
      expect(releaseStaleRefresh).toBeTruthy()
    })

    const res = await respondToHouseholdInvite(88, 'accept')
    expect(res.ok).toBe(true)

    // Now resolve the older pre-decision GET; it must be discarded.
    releaseStaleRefresh!()
    await staleRefreshPromise

    expect(getActivityItems().filter((i) => i.kind === 'household_invite')).toEqual([])
    expect(getUnreadActivityCount()).toBe(0)
  })

  it('tells the inviter who joined and links to that household in Settings (H-S1)', async () => {
    incoming = []
    joins = [
      {
        invite_id: 41,
        household_id: 12,
        household_name: 'River View',
        user_id: 7,
        username: 'Nora',
        email: 'nora@example.test',
        role: 'member',
        joined_at: '2026-12-15 09:30:00',
      },
    ]
    const host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <ActivityPanel onClose={() => {}} onSelectFocus={() => {}} />, host)

    const row = await vi.waitFor(() => {
      const el = host.querySelector('[data-test-id="activity-item-household-join:41"]')
      expect(el).toBeTruthy()
      return el!
    })
    expect(row.textContent).toContain('nora@example.test joined River View')
    expect(row.textContent).toContain('Member · You sent the invite')
    expect(getUnreadActivityCount()).toBe(1)

    host
      .querySelector<HTMLButtonElement>('[data-test-id="activity-open-household-join:41"]')!
      .click()
    expect(window.location.hash).toBe('#settings?tab=household&household=12')
    expect(getUnreadActivityCount()).toBe(0)
  })
})
