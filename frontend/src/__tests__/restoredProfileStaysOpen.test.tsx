/**
 * A restore gives every profile a new id and opens the one that was open, by its name
 * (core/storage/restoredProfile.ts). The restore is a write, so the profile list is read again, and
 * it can come in before the page reloads. App then knew only the profile it was showing, whose id
 * was gone, and moved this tab to the first of the list: the reload opened another profile than the
 * one that had been open, over a household of the one that had.
 *
 * Local-first: the real App, router and IndexedDB.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { activeProfileId, storedProfileSelection } from '../core/apiProfileScope'
import { setCurrentProfile, setProfiles, useAppState } from '../core/appStore'
import { deliverWrite } from '../core/dataVersions'
import { getDB } from '../core/storage/idb'
import { getStorageAdapter } from '../core/storage/storageFactory'

const NAMES = ['Home', 'Shop', 'Flat']
const waitLong = { timeout: 10_000 }
const state = useAppState()
let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../App')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  for (const [key, value] of onboardingDecided(['local'])) localStorage.setItem(key, value)
  localStorage.setItem('finance_had_profiles', '1')
  localStorage.setItem('currentProfileId', '2')
  localStorage.setItem('selectedProfileIds', '[2]')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  for (const [i, name] of NAMES.entries())
    await db.put('profiles', { id: i + 1, name, created_at: '2026-01-01T00:00:00.000Z' })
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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('opens the restored profile, also when the list comes in before the reload', async () => {
  const { App } = await import('../App')
  dispose = render(() => <App />, host)
  await vi.waitFor(() => {
    expect(state.currentProfile?.name).toBe('Shop')
  }, waitLong)

  // As Settings restores a backup, up to its reload (settingsState.tsx).
  const adapter = await getStorageAdapter()
  await adapter.importData(await adapter.exportData(), state.currentProfile?.name)
  deliverWrite(['profiles'])

  // The list with the new ids is in, and nothing has reloaded.
  await vi.waitFor(() => {
    expect(state.profiles.map((p) => p.name)).toEqual(NAMES)
    expect(state.profiles.every((p) => p.id > NAMES.length)).toBe(true)
  }, waitLong)
  const shop = state.profiles.find((p) => p.name === 'Shop')!
  await vi.waitFor(() => {
    expect(state.currentProfile?.id).toBe(shop.id)
  })
  expect(activeProfileId()).toBe(shop.id)
  expect(storedProfileSelection()).toEqual([shop.id])
  expect(JSON.parse(sessionStorage.getItem('tc:tab-profile')!)).toMatchObject({
    id: shop.id,
    selection: [shop.id],
  })
}, 30_000)
