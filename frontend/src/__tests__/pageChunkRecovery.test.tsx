/**
 * Lazy-route chunk load errors must escalate out of App's per-page ErrorBoundary.
 *
 * SolidJS's `lazy(() => import(...))` catches dynamic import rejections internally so `window`
 * `unhandledrejection` never fires, and throws them into the nearest `<ErrorBoundary>`. If App's
 * per-page boundary traps them inside `<PageFailure>`, clicking "Try again" calls `reset()` on the
 * already-rejected `lazy()` promise and never triggers `bootRecovery`'s one-time `reloadToLatest()`.
 *
 * Instead, App's per-page boundary invokes `recoverFromChunkError(err)` and rethrows chunk errors
 * to the root `ErrorBoundary`:
 *   1. First stale-chunk failure in a session: initiates `reloadToLatest()` once and stays silent
 *      while the reload is in flight (neither PageFailure nor CrashModal flashes).
 *   2. Second failure in the same session (reload already tried): stands down from auto-reloading
 *      and surfaces the root "Update available" CrashModal with Reload + Clear cache & reload.
 *   3. Non-chunk page errors still stay inside `<PageFailure>` ("This page didn't load").
 */
import { lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { urlOf } from '../features/__tests__/dashboardFixtures'
import type { Component } from 'solid-js'

const pwa = vi.hoisted(() => ({ reloadToLatest: vi.fn(async () => undefined) }))
vi.mock('@pwa-kit', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reloadToLatest: pwa.reloadToLatest,
}))

const lazyFailure = vi.hoisted(() => ({
  error: null as Error | null,
}))

vi.mock('../router', async () => {
  const { ApiError } = await import('../core/apiError')
  // Create a fresh lazy() component factory per mock evaluation so rejected promises do not leak
  // across tests that call vi.resetModules().
  const FailingChunkPage = lazy<Component>(() =>
    Promise.reject(
      lazyFailure.error ??
        new TypeError(
          'Failed to fetch dynamically imported module: https://x/assets/Budgets-old.js'
        )
    )
  )
  return {
    pages: {
      dashboard: () => <p data-test-id="stub-dashboard">Dashboard</p>,
      budgets: FailingChunkPage,
      analytics: () => {
        throw new ApiError(500, 'D1_ERROR: synthetic error')
      },
    },
  }
})

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const PROFILES = [
  { id: 1, name: 'Sam Sample', created_at: CREATED_AT, is_owner: 1, visibility: 'private' },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function workerStandIn() {
  return async (input: RequestInfo | URL) => {
    const path = urlOf(input).pathname
    // The deploy that replaced the build took its chunks with it.
    if (path.startsWith('/assets/')) return new Response(null, { status: 404 })
    if (path === '/api/auth/me') return json({ id: 1, username: 'sam', role: 'user' })
    if (path === '/api/profiles') return json(PROFILES)
    if (path === '/api/settings') return json({ currency: 'EUR', locale: 'en-US' })
    return json([])
  }
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  pwa.reloadToLatest.mockClear()
  lazyFailure.error = new TypeError(
    'Failed to fetch dynamically imported module: https://x/assets/Budgets-old.js'
  )
  setShowDropdown(false)
  setIsProfileModalOpen(false)
  setIsQuickAddOpen(false)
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
  sessionStorage.clear()
  vi.resetModules()
})

async function mountUnderRootBoundary() {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  for (const [key, value] of onboardingDecided([1])) localStorage.setItem(key, value)
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', JSON.stringify([1]))
  const [{ App }, { ErrorBoundary }, appStore] = await Promise.all([
    import('../App'),
    import('../components/ErrorBoundary'),
    import('../core/appStore'),
  ])
  const state = appStore.useAppState()
  dispose = render(
    () => (
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    ),
    host
  )
  await vi.waitFor(() => {
    expect(state.currentProfile?.id).toBe(1)
  })
  await settle()
  return appStore
}

describe('per-page ErrorBoundary chunk-load escalation', () => {
  it('triggers one-time reloadToLatest and stays silent on first lazy-route chunk failure', async () => {
    const appStore = await mountUnderRootBoundary()
    appStore.setPage('budgets')
    await settle()

    expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
    expect(byTestId('page-failure')).toBeNull()
    expect(byTestId('crash-modal')).toBeNull()
  })

  it('escalates to root Update available modal once recovery already ran this session', async () => {
    sessionStorage.setItem('tc-chunk-reloaded', '1')
    const appStore = await mountUnderRootBoundary()
    appStore.setPage('budgets')
    await settle()

    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
    expect(byTestId('page-failure')).toBeNull()
    const modal = byTestId('crash-modal')
    expect(modal).not.toBeNull()
    expect(modal!.textContent).toContain('Update available')
    expect(modal!.textContent).toContain('Clear cache & reload')

    const reloadButton = [...modal!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Reload'
    )
    expect(reloadButton).toBeDefined()
    reloadButton!.click()
    await vi.waitFor(() => {
      expect(pwa.reloadToLatest).toHaveBeenCalledTimes(1)
    })
  })

  it('keeps non-chunk page errors inside PageFailure', async () => {
    const appStore = await mountUnderRootBoundary()
    expect(useAppState).toBeDefined()
    appStore.setPage('analytics')
    await settle()

    expect(pwa.reloadToLatest).not.toHaveBeenCalled()
    expect(byTestId('page-failure')).not.toBeNull()
    expect(byTestId('crash-modal')).toBeNull()
  })
})
