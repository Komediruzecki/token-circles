/**
 * The add fan is loaded on demand (components/OrbitAdd/lazyOrbitAdd.ts). index.tsx asks for it as
 * the app starts, and the fan's module is fetched only when the redesign gate is open. Whether the
 * production entry holds any of the fan is checked on the build itself
 * (scripts/check-production-entry.mjs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as RedesignGate from '../../../core/redesignGate'

const state = vi.hoisted(() => ({ canOpen: true, shown: false, loads: 0 }))

vi.mock('../../../core/redesignGate', () => ({
  get REDESIGN_CAN_OPEN() {
    return state.canOpen
  },
  redesignShown: () => state.shown,
}))
vi.mock('../OrbitAdd', () => {
  state.loads++
  return { default: () => null }
})

beforeEach(() => {
  vi.resetModules()
  state.canOpen = true
  state.loads = 0
})

describe('preloadOrbitAddIfShown', () => {
  it('does not ask for the fan with the gate closed', async () => {
    state.shown = false
    const { preloadOrbitAddIfShown } = await import('../lazyOrbitAdd')
    expect(preloadOrbitAddIfShown()).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(state.loads).toBe(0)
  })

  it('does not ask in a build whose gate cannot open, whatever the gate would say', async () => {
    state.canOpen = false
    state.shown = true
    const { preloadOrbitAddIfShown } = await import('../lazyOrbitAdd')
    expect(preloadOrbitAddIfShown()).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(state.loads).toBe(0)
  })

  it('asks for it with the gate open, once however often it is called', async () => {
    state.shown = true
    const { LazyOrbitAdd, preloadOrbitAddIfShown } = await import('../lazyOrbitAdd')
    expect(preloadOrbitAddIfShown()).toBe(true)
    expect(preloadOrbitAddIfShown()).toBe(true)
    await LazyOrbitAdd.preload()
    expect(state.loads).toBe(1)
  })
})

describe("the fan's import", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // The loader tests the build's mode and flag itself, so that a build with the gate closed leaves
  // the import and its chunk out. Its answer must be REDESIGN_CAN_OPEN's in every one of them.
  it('is made exactly where the gate can open', async () => {
    const answers = new Set<boolean>()
    for (const mode of ['production', 'dev', 'development', 'test']) {
      for (const flag of ['', 'false', '1', 'true']) {
        vi.stubEnv('MODE', mode)
        vi.stubEnv('VITE_ENABLE_REDESIGN', flag)
        vi.resetModules()
        const gate = await vi.importActual<typeof RedesignGate>('../../../core/redesignGate')
        const { LazyOrbitAdd } = await import('../lazyOrbitAdd')
        const answer = await LazyOrbitAdd.preload().then(
          () => 'loaded',
          (err: unknown) => (err instanceof Error ? err.message : String(err))
        )
        const where = `${mode}, VITE_ENABLE_REDESIGN=${flag}`
        expect(answer, where).toBe(
          gate.REDESIGN_CAN_OPEN
            ? 'loaded'
            : 'This build has no add button: its redesign gate stays closed.'
        )
        answers.add(gate.REDESIGN_CAN_OPEN)
      }
    }
    // Both answers came up: the modes above reach a build whose gate cannot open, and one that can.
    expect([...answers].sort()).toEqual([false, true])
  })
})
