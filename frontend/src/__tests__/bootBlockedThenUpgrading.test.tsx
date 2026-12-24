/**
 * An upgrade another tab held up, then runs (round 3 of #894, finding 3). Local-first start-up held
 * by an older tab ends on the boot failure "Another Token Circles tab or window is holding this
 * update up". Once that tab lets go and this one's upgrade starts (STORAGE_UPGRADING_EVENT), the
 * screen says "Updating the data on this device for the new version", with nothing to press (a
 * reload would start the upgrade over), and the app opens once it is done.
 *
 * 3,000 invented rows at v12 make the upgrade take a while, as a phone's would. From the review's
 * probe.
 */
import { openDB } from 'idb'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles } from '../core/appStore'
import { createV12Schema } from '../core/storage/__tests__/v12Schema'
import type { IDBPDatabase } from 'idb'

vi.mock('../router', () => ({
  pages: { dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p> },
}))

const reloadToLatest = vi.hoisted(() => vi.fn(async () => 'reloading' as const))
vi.mock('@pwa-kit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  reloadToLatest,
}))

const DB_NAME = 'finance-manager'
const ROWS = 3000

let host: HTMLDivElement
let dispose: (() => void) | undefined
let held: IDBPDatabase | null = null

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  setProfiles([])
  setCurrentProfile(null)
  setPage('dashboard')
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
  await new Promise<void>((done) => {
    const request = globalThis.indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = () => {
      done()
    }
    request.onerror = () => {
      done()
    }
    request.onblocked = () => {
      done()
    }
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  held?.close()
  held = null
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  vi.resetModules()
})

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('local-first start-up, blocked, then upgrading', () => {
  it('says the data is being updated, with no Reload, once the other tab lets go', async () => {
    // The older tab: v12, with rows to upgrade, holding the database and never letting go.
    held = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
    const tx = held.transaction(['profiles', 'transactions'], 'readwrite')
    await tx.objectStore('profiles').put({ id: 1, name: 'Sample Household' })
    const store = tx.objectStore('transactions')
    for (let i = 1; i <= ROWS; i += 1) {
      void store.put({
        id: i,
        profile_id: 1,
        description: `Sample shop ${i}`,
        amount: 10 + (i % 50),
        date: '2026-01-15',
        type: 'expense',
        category_id: null,
        currency: 'EUR',
        import_id: 'sample-import',
      })
    }
    await tx.done

    vi.resetModules()
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_had_profiles', '1')
    localStorage.setItem('finance-screen', 'app')
    for (const [key, value] of onboardingDecided(['local'])) localStorage.setItem(key, value)
    const idb = (await import('../core/storage/idb.js')) as Record<string, unknown>
    ;(idb.__setOpenDeadlineForTest as (ms: number | null) => void)(50)
    const [{ App }, { ErrorBoundary }, { STORAGE_UPGRADING_EVENT }] = await Promise.all([
      import('../App'),
      import('../components/ErrorBoundary'),
      import('../core/apiError'),
    ])
    dispose = render(
      () => (
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      ),
      host
    )
    await vi.waitFor(
      () => {
        expect(byTestId('boot-failure')?.dataset.kind).toBe('storage')
      },
      { timeout: 10_000 }
    )
    const blockedWords = byTestId('boot-failure')?.querySelector('p')?.textContent ?? ''
    expect(blockedWords).toContain('Another Token Circles tab or window is holding this update up')

    // What the screen says while this tab's upgrade runs.
    let during: { text: string; reload: boolean } | null = null
    window.addEventListener(
      STORAGE_UPGRADING_EVENT,
      () => {
        during = {
          text: host.textContent ?? '',
          reload: byTestId('boot-failure-reload') !== null,
        }
      },
      { once: true }
    )
    // The person closes the other tab, as the screen asks.
    held.close()
    held = null

    await vi.waitFor(
      () => {
        expect(during).not.toBeNull()
      },
      { timeout: 60_000 }
    )
    const seen = during as unknown as { text: string; reload: boolean }
    expect(seen.text).toContain(
      'Updating the data on this device for the new version. Keep Token Circles open: it finishes by itself.'
    )
    expect(seen.reload, 'a Reload while it upgrades starts the upgrade over').toBe(false)

    // And then it carries on by itself.
    await vi.waitFor(
      () => {
        expect(byTestId('app-shell')).not.toBeNull()
      },
      { timeout: 60_000 }
    )
  }, 150_000)
})
