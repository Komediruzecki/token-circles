/**
 * What the app's frame says around a page: the menu's names and groups, the name on a phone's strip, the
 * plain add button of a profile that is only looked at, a quick entry kept, and signing out with entries
 * that can't be read. The real App, with stand-ins for its pages and its two quick entries. Each text in
 * English, and no plain word left in the test language. Every name is invented.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import {
  setCurrentProfile,
  setIsQuickAddOpen,
  setPage,
  setProfiles,
  setSidebarCollapsed,
} from '../core/appStore'
import { SIGN_OUT_REQUEST_EVENT } from '../core/signOutRequest'
import { toasts } from '../core/toastStore'
import { urlOf } from '../features/__tests__/dashboardFixtures'
import { answer } from './fakeServer'
import { draw, lines, noPlainWordIsLeft, one, play, setTheStage, settle } from './scenes'
import type * as EntryQueueModule from '../core/entryQueue'
import type { Answer } from './fakeServer'
import type { Scene } from './scenes'

const kept = vi.hoisted(() => ({
  entries: 0,
  save: undefined as ((row: unknown) => void) | undefined,
}))
vi.mock('../core/entryQueue', async (original) => ({
  ...(await original<typeof EntryQueueModule>()),
  keptEntryCount: () => kept.entries,
  entryQueueWrites: () => Promise.reject(new Error('not loaded')),
}))
vi.mock('../components/CommandBar', () => ({
  default: (props: { onSave: (row: unknown) => void }) => {
    kept.save = props.onSave
    return null
  },
}))
vi.mock('../components/GuidedOrbit', () => ({ default: () => null }))
// Stand-in pages: the frame around them is under test, and each real page costs a lot to load.
vi.mock('../router', () => {
  const names = ['dashboard', 'transactions', 'categories', 'budgets', 'loans', 'goals', 'bills']
  names.push('progress', 'grossNet', 'rentBuy', 'compound', 'emergency', 'carCosts', 'import')
  names.push('accounts', 'counterparties', 'people', 'portfolio', 'tags', 'retirement', 'housing')
  names.push('analytics', 'settings', 'transferReviews', 'notFound')
  return { pages: Object.fromEntries(names.map((name) => [name, () => <p>PAGE-A</p>])) }
})

const created_at = '2026-01-01T00:00:00.000Z'
const OWN = { id: 1, name: 'NAME-A', created_at, is_owner: 1, visibility: 'private' }
const SHARED = {
  ...{ id: 2, name: 'NAME-B', created_at, is_owner: 0, visibility: 'household_view' },
  ...{ household_id: 9, household_name: 'HOME-A' },
}
const ANSWERS: Record<string, Answer> = {
  'GET /api/auth/me': { id: 1, username: 'NAME-A', role: 'user' },
  'GET /api/profiles': [OWN, SHARED],
  'GET /api/settings': { currency: 'EUR', locale: 'en-US' },
  ...Object.fromEntries(
    ['transactions', 'bills', 'categories', 'accounts', 'import-logs'].map((list) => [
      `GET /api/${list}`,
      [],
    ])
  ),
}

/** The App, signed in, on a page, as wide as a desktop or a phone. */
const scene = (
  name: string,
  { page = 'dashboard', profile = OWN, phone = false } = {} as {
    page?: string
    profile?: typeof OWN
    phone?: boolean
  },
  then?: () => unknown
): Scene => [
  name,
  ANSWERS,
  async () => {
    kept.entries = 0
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...{ matches: phone && query.includes('max-width'), media: query, onchange: null },
      ...{ addEventListener: () => {}, removeEventListener: () => {} },
      ...{ addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false },
    }))
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      answer(init?.method ?? 'GET', urlOf(input).pathname)
    )
    Element.prototype.scrollIntoView = () => {}
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
    localStorage.setItem('currentProfileId', String(profile.id))
    localStorage.setItem('selectedProfileIds', JSON.stringify([profile.id]))
    setProfiles([])
    setCurrentProfile(null)
    setIsQuickAddOpen(false)
    setSidebarCollapsed(true)
    const { App } = await import('../App')
    await draw(() => <App />)
    await vi.waitFor(() => {
      expect(one('#rail-group-tools') ?? one('nav a[href]')).not.toBeNull()
    }, WAIT)
    await settle()
    setPage(page as 'dashboard')
    await settle()
    await then?.()
    await settle()
  },
]
const WAIT = { timeout: 15_000 }
vi.setConfig({ testTimeout: 30_000 })

const SCENES: readonly Scene[] = [
  scene('the menu'),
  scene('a profile that is only looked at', { profile: SHARED }),
  scene('a phone, on Transfers to check', { page: 'transferReviews', phone: true }),
  scene('a phone, on Gross to net', { page: 'grossNet', phone: true }),
  scene('a quick entry is kept', {}, async () => {
    setIsQuickAddOpen(true)
    await vi.waitFor(() => {
      expect(kept.save).toBeDefined()
    }, WAIT)
    kept.save!({ id: 7 })
    setIsQuickAddOpen(false)
  }),
  scene('signing out, the entries that wait not read', {}, () => {
    kept.entries = 2
    window.dispatchEvent(new Event(SIGN_OUT_REQUEST_EVENT))
  }),
]

setTheStage({ now: new Date(2026, 11, 13, 12) })
beforeAll(async () => {
  await import('../App')
}, 120_000)

const nav = () => lines('nav a[href], nav button')

describe('in English', () => {
  it('names every page and group of the menu', async () => {
    await play(SCENES, 'the menu')
    expect(nav()).toMatchSnapshot()
    expect(one('nav').getAttribute('aria-label')).toBe('Main')
    expect(one('[data-rail-toggle]').getAttribute('aria-label')).toBe('Toggle sidebar')
  })
  it('names the plain add button, and the keys for it', async () => {
    await play(SCENES, 'a profile that is only looked at')
    expect(one('button[aria-label="Quick add entry"]')).not.toBeNull()
  })
  it.each([
    ['a phone, on Transfers to check', 'Transfers to check'],
    ['a phone, on Gross to net', 'Gross to net (Croatia)'],
  ])('%s, the strip says %s', async (name, title) => {
    await play(SCENES, name)
    // The name shows once the page's own title is out of sight; it is on the strip all along.
    expect(lines('[data-shown], [aria-hidden="true"]')).toContain(title)
  })
  it('says an entry was added, with Undo', async () => {
    await play(SCENES, 'a quick entry is kept')
    expect(toasts().map(({ message, action }) => [message, action?.label])).toEqual([
      ['Entry added', 'Undo'],
    ])
  })
  it('says why it did not sign out', async () => {
    await play(SCENES, 'signing out, the entries that wait not read')
    expect(toasts().map(({ message }) => message)).toEqual([
      "Couldn't check the entries waiting on this device. Try signing out again.",
    ])
  })
})

noPlainWordIsLeft(SCENES, ['NAME-A', 'NAME-B', 'HOME-A', 'PAGE-A', 'NA', 'Token Circles'])
