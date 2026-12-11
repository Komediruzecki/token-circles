/**
 * The Orbit rail is loaded on demand (components/OrbitRail/lazyOrbitRail.ts): App draws it through
 * `LazyOrbitRail`, and index.tsx asks for it as the app starts, only when the gate is open and the
 * window is wider than a phone. Whether the production entry holds any of the rail is checked on
 * the build itself (scripts/check-production-entry.mjs, run in CI).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrbitRail } from '../OrbitRail'
import type * as Gate from '../../../core/redesignGate'
import type * as RailState from '../railState'
import type { RailMode } from '../railState'

const state = vi.hoisted(() => ({ shown: false, mode: 'rail' as RailMode }))

vi.mock('../../../core/redesignGate', async (original) => ({
  ...(await original<typeof Gate>()),
  redesignShown: () => state.shown,
}))
vi.mock('../railState', async (original) => ({
  ...(await original<typeof RailState>()),
  railMode: () => state.mode,
}))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the rail on demand', () => {
  it('loads OrbitRail itself, once however often it is asked for', async () => {
    const { LazyOrbitRail, preloadOrbitRail } = await import('../lazyOrbitRail')
    preloadOrbitRail()
    const first = LazyOrbitRail.preload()
    preloadOrbitRail()
    expect(LazyOrbitRail.preload()).toBe(first)
    expect((await first).default).toBe(OrbitRail)
  })

  const MODES: RailMode[] = ['rail', 'captioned', 'open', 'drawer']

  it.each(MODES)('at start, asks for nothing while the gate is closed (%s)', async (mode) => {
    const { LazyOrbitRail, preloadOrbitRailIfShown } = await import('../lazyOrbitRail')
    state.shown = false
    state.mode = mode
    const preload = vi.spyOn(LazyOrbitRail, 'preload')
    expect(preloadOrbitRailIfShown()).toBe(false)
    expect(preload).not.toHaveBeenCalled()
  })

  it('at start, asks for nothing on a phone, whose drawer is not the rail', async () => {
    const { LazyOrbitRail, preloadOrbitRailIfShown } = await import('../lazyOrbitRail')
    state.shown = true
    state.mode = 'drawer'
    const preload = vi.spyOn(LazyOrbitRail, 'preload')
    expect(preloadOrbitRailIfShown()).toBe(false)
    expect(preload).not.toHaveBeenCalled()
  })

  it.each(MODES.filter((mode) => mode !== 'drawer'))(
    'at start, asks for the rail once when the gate is open (%s)',
    async (mode) => {
      const { LazyOrbitRail, preloadOrbitRailIfShown } = await import('../lazyOrbitRail')
      state.shown = true
      state.mode = mode
      const preload = vi.spyOn(LazyOrbitRail, 'preload')
      expect(preloadOrbitRailIfShown()).toBe(true)
      expect(preload).toHaveBeenCalledTimes(1)
    }
  )
})
