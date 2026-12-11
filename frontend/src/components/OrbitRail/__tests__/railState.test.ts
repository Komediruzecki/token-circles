/**
 * Which layout the rail takes (components/OrbitRail/railState.ts): the width picks a default, and
 * the pin, stored as `sidebarPinned`, overrides it on desktop and wide windows only. With no key
 * stored the default follows the width.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bandFor,
  modeFor,
  PIN_KEY,
  railMode,
  resetRailStateForTests,
  setRailPinned,
} from '../railState'

/** A matchMedia that answers for a window `width` px wide, and lets the width change. */
function fakeWidth(initial: number) {
  let width = initial
  const listeners = new Set<() => void>()
  const answer = (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query)
    const min = /min-width:\s*(\d+)px/.exec(query)
    if (max) return width <= Number(max[1])
    if (min) return width >= Number(min[1])
    return false
  }
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return answer(query)
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }))
  return (next: number) => {
    width = next
    for (const fn of listeners) fn()
  }
}

describe('modeFor', () => {
  it('takes the width default when nothing is pinned', () => {
    expect(modeFor('phone', null)).toBe('drawer')
    expect(modeFor('tablet', null)).toBe('captioned')
    expect(modeFor('desktop', null)).toBe('rail')
    expect(modeFor('wide', null)).toBe('open')
  })

  it('lets the pin override the default on desktop and wide windows only', () => {
    expect(modeFor('desktop', '1')).toBe('open')
    expect(modeFor('wide', '0')).toBe('rail')
    expect(modeFor('tablet', '1')).toBe('captioned')
    expect(modeFor('phone', '1')).toBe('drawer')
  })
})

describe('bandFor', () => {
  it('reads the four bands at their edges', () => {
    const at = (w: number) =>
      bandFor((q) => {
        const max = /max-width:\s*(\d+)px/.exec(q)
        const min = /min-width:\s*(\d+)px/.exec(q)
        return max ? w <= Number(max[1]) : w >= Number(min![1])
      })
    expect([768, 769, 1023, 1024, 1439, 1440].map(at)).toEqual([
      'phone',
      'tablet',
      'tablet',
      'desktop',
      'desktop',
      'wide',
    ])
  })
})

describe('the rail state', () => {
  beforeEach(() => {
    localStorage.clear()
    resetRailStateForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetRailStateForTests()
  })

  it('follows the width while no pin is stored', () => {
    const resize = fakeWidth(1280)
    expect(railMode()).toBe('rail')
    resize(1600)
    expect(railMode()).toBe('open')
    resize(900)
    expect(railMode()).toBe('captioned')
    resize(390)
    expect(railMode()).toBe('drawer')
  })

  it('keeps the pin across a reload, and across widths it applies to', () => {
    const resize = fakeWidth(1280)
    setRailPinned(true)
    expect(localStorage.getItem(PIN_KEY)).toBe('1')
    expect(railMode()).toBe('open')
    resetRailStateForTests()
    expect(railMode()).toBe('open')
    resize(900)
    expect(railMode()).toBe('captioned')
    resize(1600)
    setRailPinned(false)
    expect(localStorage.getItem(PIN_KEY)).toBe('0')
    expect(railMode()).toBe('rail')
  })

  it('pairs each band with its own query, however the browser writes the query back', () => {
    // A browser may hand back a query in its own form: (max-width:1023px) for (max-width: 1023px).
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: /max-width: 1023px/.test(query),
      media: query.replace(/: /g, ':'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    expect(railMode()).toBe('captioned')
  })

  it('takes the rail when matchMedia is missing, as in jsdom', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(railMode()).toBe('rail')
  })
})
