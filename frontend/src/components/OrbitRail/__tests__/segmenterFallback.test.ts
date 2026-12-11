/**
 * The rail's modules load with every page, gate open or closed, so nothing in them may need a
 * newer API than the app does. Intl.Segmenter came late to some browsers (Firefox 125, Safari
 * 14.1): without it the household module must still load, and initials fall back to code points.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('the household module without Intl.Segmenter', () => {
  const segmenter = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')

  afterEach(() => {
    if (segmenter) Object.defineProperty(Intl, 'Segmenter', segmenter)
    vi.resetModules()
  })

  it('loads, and still gives a profile two letters', async () => {
    Reflect.deleteProperty(Intl, 'Segmenter')
    expect('Segmenter' in Intl).toBe(false)
    vi.resetModules()

    const loading = import('../RailHousehold')
    await expect(loading).resolves.toHaveProperty('initialsOf')
    const { initialsOf } = await loading
    expect(initialsOf('Example Mid Income')).toBe('EM')
    expect(initialsOf('Lena')).toBe('Le')
  })
})
