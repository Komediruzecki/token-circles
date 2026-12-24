/**
 * Local-first start-up held up by another tab, whose upgrade then starts and is cut short
 * (follow-up to #894, finding 6).
 *
 * Once this tab's upgrade starts, the blocked failure goes and start-up waits for the database to
 * open (App.tsx onUpgrading). An upgrade the browser aborts (a quota error while a backfill
 * rewrites rows; here the versionchange transaction is aborted at its first add) rejects the open
 * with no request waiting on it, so no open ever came and the screen kept saying "it finishes by
 * itself" with nothing to press. Now the failure comes back saying the data on this device did not
 * change, with Try again, which opens it; and idb's rejected tx.done never reaches ErrorBoundary.
 *
 * Every value here is invented.
 */
import { openDB } from 'idb'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onboardingDecided } from '../../tests/onboarding-decided'
import { setCurrentProfile, setPage, setProfiles } from '../core/appStore'
import { createV12Schema } from '../core/storage/__tests__/v12Schema'
import { STORAGE } from '../core/storage/storageTrouble.messages'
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

describe('local-first start-up, held up, then an upgrade that is cut short', () => {
  it('says the data did not change and offers Try again, which opens the app', async () => {
    held = await openDB(DB_NAME, 12, { upgrade: createV12Schema })
    const tx = held.transaction(['profiles', 'transactions'], 'readwrite')
    await tx.objectStore('profiles').put({ id: 1, name: 'Sample Household' })
    await tx.objectStore('transactions').put({
      id: 1,
      profile_id: 1,
      description: 'Sample shop',
      amount: 12,
      date: '2026-01-15',
      type: 'expense',
      category_id: null,
      currency: 'EUR',
      import_id: 'sample-import',
    })
    await tx.done

    vi.resetModules()
    localStorage.setItem('finance_storage_mode', 'serverless')
    localStorage.setItem('finance_had_profiles', '1')
    localStorage.setItem('finance-screen', 'app')
    for (const [key, value] of onboardingDecided(['local'])) localStorage.setItem(key, value)
    const idb = (await import('../core/storage/idb.js')) as Record<string, unknown>
    ;(idb.__setOpenDeadlineForTest as (ms: number | null) => void)(50)
    const [{ App }, { ErrorBoundary }] = await Promise.all([
      import('../App'),
      import('../components/ErrorBoundary'),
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

    // The browser aborts the upgrade at its first write, as a quota error would.
    const storeProto = (
      globalThis as { IDBObjectStore: { prototype: { add: (...a: unknown[]) => unknown } } }
    ).IDBObjectStore.prototype
    const realAdd = storeProto.add
    let cut = false
    storeProto.add = function (
      this: { transaction: { mode: string; abort: () => void } },
      ...args: unknown[]
    ) {
      if (!cut && this.transaction.mode === 'versionchange') {
        cut = true
        this.transaction.abort()
      }
      return realAdd.apply(this, args)
    }
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // The person closes the other tab, as the screen asks.
      held.close()
      held = null
      await vi.waitFor(
        () => {
          expect(cut).toBe(true)
        },
        { timeout: 30_000 }
      )
      await vi.waitFor(
        () => {
          expect(byTestId('boot-failure')?.dataset.kind).toBe('storage')
        },
        { timeout: 10_000 }
      )
    } finally {
      storeProto.add = realAdd
    }
    expect(host.textContent).toContain(STORAGE.why('unfinished'))
    expect(host.textContent).not.toContain('it finishes by itself')
    expect(byTestId('crash-modal'), 'no crash screen').toBeNull()

    byTestId('boot-failure-retry')?.click()
    await vi.waitFor(
      () => {
        expect(byTestId('app-shell')).not.toBeNull()
      },
      { timeout: 30_000 }
    )
    const db = await openDB(DB_NAME)
    expect((await db.getAll('transaction_sources')).length, 'every step ran').toBe(1)
    db.close()
  }, 120_000)
})
