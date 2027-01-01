/**
 * "Updating the data on this device for the new version" is for a device that has data of an older
 * version. A new browser's database is made by the same step of the browser (an upgrade from
 * version 0), and every new visitor read it over an app that had nothing to update.
 *
 * Every value here is invented.
 */
import { deleteDB, openDB } from 'idb'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { BOOT } from '../components/boot.messages'
import { STORAGE_NEW_EVENT } from '../core/apiError'
import { setCurrentProfile, setLoading, setPage, setProfiles } from '../core/appStore'
import { createV12Schema } from '../core/storage/__tests__/v12Schema'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))
vi.mock('@pwa-kit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reloadToLatest: vi.fn(async () => 'reloading' as const),
}))

const DB_NAME = 'finance-manager'
const UPDATING = BOOT.waiting('upgrading')

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  await deleteDB(DB_NAME)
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
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
  setLoading(true)
  localStorage.setItem('finance_storage_mode', 'serverless')
  for (const [key, value] of onboardingDecided(['local'])) localStorage.setItem(key, value)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

/** Starts the app and gives whether the boot screen said, at any moment, that it updates. */
async function saidUpdating(): Promise<boolean> {
  vi.resetModules()
  const { App } = await import('../App')
  let said = false
  const watch = new MutationObserver(() => {
    said ||= host.textContent.includes(UPDATING)
  })
  watch.observe(host, { childList: true, characterData: true, subtree: true })
  dispose = render(() => <App />, host)
  await vi.waitFor(
    () => {
      expect(host.querySelector('[data-test-id="stub-dashboard"]')).not.toBeNull()
    },
    { timeout: 20_000 }
  )
  watch.disconnect()
  return said
}

describe('the boot screen', () => {
  it('hears that the device is new when it is, and only then', async () => {
    const heard = vi.fn()
    window.addEventListener(STORAGE_NEW_EVENT, heard)
    onTestFinished(() => {
      window.removeEventListener(STORAGE_NEW_EVENT, heard)
    })
    await saidUpdating()
    expect(heard).toHaveBeenCalledTimes(1)
    dispose?.()
    setLoading(true)
    await saidUpdating()
    expect(heard).toHaveBeenCalledTimes(1)
  }, 30_000)

  it('reads that the device is being set up, where a new one is slow', async () => {
    // The new database answers 2.5 s late.
    const proto = IDBOpenDBRequest.prototype
    const listen = Reflect.get(proto, 'addEventListener') as (
      this: IDBOpenDBRequest,
      type: string,
      heard: EventListenerOrEventListenerObject
    ) => void
    vi.spyOn(proto, 'addEventListener').mockImplementation(function (
      this: IDBOpenDBRequest,
      type: string,
      heard: EventListenerOrEventListenerObject
    ) {
      const late = (event: Event) => {
        setTimeout(() => {
          if (typeof heard === 'function') heard.call(this, event)
        }, 2_500)
      }
      listen.call(this, type, type === 'success' ? late : heard)
    })
    vi.resetModules()
    const { App } = await import('../App')
    dispose = render(() => <App />, host)
    await vi.waitFor(
      () => {
        expect(host.textContent).toContain(`Still loading. ${BOOT.waiting('new')}`)
      },
      { timeout: 8_000 }
    )
    await vi.waitFor(
      () => {
        expect(host.querySelector('[data-test-id="stub-dashboard"]')).not.toBeNull()
      },
      { timeout: 15_000 }
    )
  }, 30_000)

  it('says nothing of an update on a device that had no data', async () => {
    expect(await saidUpdating()).toBe(false)
  }, 30_000)

  it('says it while data of an older version is brought up', async () => {
    localStorage.setItem('finance_had_profiles', '1')
    const old = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
    await old.put('profiles', { id: 1, name: 'Sample Household' })
    old.close()
    expect(await saidUpdating()).toBe(true)
  }, 30_000)
})
