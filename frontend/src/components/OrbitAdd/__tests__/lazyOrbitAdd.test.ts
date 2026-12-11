/**
 * The add fan is loaded on demand (components/OrbitAdd/lazyOrbitAdd.ts). index.tsx asks for it as
 * the app starts, and the fan's module is fetched only when the redesign gate is open. Whether the
 * production entry holds any of the fan is checked on the build itself
 * (scripts/check-production-entry.mjs).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ shown: false, loads: 0 }))

vi.mock('../../../core/redesignGate', () => ({ redesignShown: () => state.shown }))
vi.mock('../OrbitAdd', () => {
  state.loads++
  return { default: () => null }
})

beforeEach(() => {
  vi.resetModules()
  state.loads = 0
})

describe('preloadOrbitAdd', () => {
  it('does not ask for the fan with the gate closed', async () => {
    state.shown = false
    const { preloadOrbitAdd } = await import('../lazyOrbitAdd')
    expect(preloadOrbitAdd()).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(state.loads).toBe(0)
  })

  it('asks for it with the gate open, once however often it is called', async () => {
    state.shown = true
    const { LazyOrbitAdd, preloadOrbitAdd } = await import('../lazyOrbitAdd')
    expect(preloadOrbitAdd()).toBe(true)
    expect(preloadOrbitAdd()).toBe(true)
    await LazyOrbitAdd.preload()
    expect(state.loads).toBe(1)
  })
})
