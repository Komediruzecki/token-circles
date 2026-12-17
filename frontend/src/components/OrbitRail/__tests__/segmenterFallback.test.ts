/**
 * The rail's modules load with every page, so nothing in them may need a newer API than the app
 * does. Intl.Segmenter came late to some browsers (Firefox 125, Safari
 * 14.1): without it the household module must still load, and initials fall back to code points.
 * The initials live in utils/profileInitials.ts, which the owner badge on bills loads too.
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

    await expect(import('../RailHousehold')).resolves.toHaveProperty('RailHousehold')
    const loading = import('../../../utils/profileInitials')
    await expect(loading).resolves.toHaveProperty('initialsOf')
    const { initialsOf } = await loading
    expect(initialsOf('Example Mid Income')).toBe('EM')
    expect(initialsOf('Lena')).toBe('Le')
  })
})
