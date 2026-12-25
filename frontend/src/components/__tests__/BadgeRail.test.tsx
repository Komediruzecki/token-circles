import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'solid-js'
import type * as AppStoreModule from '../../core/appStore'

vi.mock('../../core/appStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AppStoreModule>()
  return { ...actual, setPage: vi.fn() }
})
vi.mock('../../core/achievementsStore', () => ({
  unlocks: () => (globalThis as never as { __rail: RailState }).__rail.unlocks,
  streak: () => (globalThis as never as { __rail: RailState }).__rail.streak,
}))

interface RailState {
  unlocks: Array<{ id: string; earnedOn: string; unlockedAt: string }>
  streak: number
}
const state: RailState = { unlocks: [], streak: 0 }
;(globalThis as never as { __rail: RailState }).__rail = state

import { setCurrentProfile, setPage } from '../../core/appStore'
import BadgeRail, { streakLabel } from '../BadgeRail'

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
  setCurrentProfile(null)
  vi.mocked(setPage).mockClear()
})
const mount = (el: () => JSX.Element): HTMLDivElement => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  return host
}

describe('BadgeRail', () => {
  it('lists earned badges newest first, keyboard reachable, and opens Progress', () => {
    state.streak = 2
    state.unlocks = [
      { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-07-02T00:00:00.000Z' },
      { id: 'one-month', earnedOn: '2026-08-01', unlockedAt: '2026-08-03T00:00:00.000Z' },
    ]
    const c = mount(() => <BadgeRail />)
    const items = [...c.querySelectorAll('[data-rail-item]')]
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('One month')
    expect(items[1].textContent).toContain('First entry')
    expect(c.textContent).toContain('2 months in a row')
    const list = c.querySelector('ul[aria-label]') as HTMLElement
    expect(list.getAttribute('tabindex')).toBe('0')
    ;(c.querySelector('[data-test-id="badges-see-all"]') as HTMLButtonElement).click()
    expect(setPage).toHaveBeenCalledWith('progress')
  })

  it('scrolls the shelf sideways on a wheel, and stops when unmounted', () => {
    state.streak = 1
    state.unlocks = [
      { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-07-02T00:00:00.000Z' },
    ]
    const c = mount(() => <BadgeRail />)
    const shelf = c.querySelector('ul[aria-label]') as HTMLElement
    // jsdom lays nothing out, so the strip has to be told it overflows.
    Object.defineProperty(shelf, 'scrollWidth', { value: 900, configurable: true })
    Object.defineProperty(shelf, 'clientWidth', { value: 300, configurable: true })
    const roll = (): boolean => {
      const e = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })
      shelf.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(roll()).toBe(true)
    expect(shelf.scrollLeft).toBe(120)
    // The listener is registered through onCleanup in the ref callback; disposing must drop it.
    dispose?.()
    dispose = undefined
    expect(roll()).toBe(false)
    expect(shelf.scrollLeft).toBe(120)
  })

  it('says what will appear before the first badge is earned', () => {
    state.streak = 0
    state.unlocks = []
    const c = mount(() => <BadgeRail />)
    expect(c.querySelector('[data-test-id="badge-rail-empty"]')).not.toBeNull()
    expect(c.querySelectorAll('[data-rail-item]')).toHaveLength(0)
    expect(c.textContent).toContain('Start a streak')
  })

  it('pluralises the streak', () => {
    expect(streakLabel(0)).toBe('Start a streak')
    expect(streakLabel(0, true)).toBe('No streak yet')
    expect(streakLabel(1)).toBe('1 month in a row')
    expect(streakLabel(9)).toBe('9 months in a row')
  })

  it('shows quiet copy without a streak nudge on a read-only profile', () => {
    state.streak = 0
    state.unlocks = []
    setCurrentProfile({
      id: 2,
      name: 'Robin Sample',
      created_at: '2026-01-01T00:00:00.000Z',
      visibility: 'household_view',
      is_owner: false,
    })
    const c = mount(() => <BadgeRail />)
    expect(c.textContent).toContain('No streak yet')
    expect(c.textContent).toContain('No badges earned yet.')
    expect(c.textContent).not.toContain('Start a streak')
    expect(c.textContent).not.toContain('Your first badge lands after three entries in a month.')
  })
})

describe('the strip in words', () => {
  const said = (c: HTMLElement): string[] => [
    c.querySelector('section')!.getAttribute('aria-label')!,
    c.querySelector('[data-test-id="badges-see-all"]')!.textContent!,
    c.querySelector('ul')?.getAttribute('aria-label') ??
      c.querySelector('[data-test-id="badge-rail-empty"]')!.textContent!,
  ]

  it('names itself, its way to all of them, and the row', () => {
    state.unlocks = [
      { id: 'first-entry', earnedOn: '2026-07-01', unlockedAt: '2026-07-02T00:00:00.000Z' },
    ]
    expect(said(mount(() => <BadgeRail />))).toEqual([
      'Badges',
      'See all',
      'Badges earned. Scroll sideways to browse.',
    ])
  })

  it('says how the first one lands, but not to somebody who only reads along', () => {
    state.unlocks = []
    const empty = () => said(mount(() => <BadgeRail />))[2]
    expect(empty()).toBe('Your first badge lands after three entries in a month.')
    dispose?.()
    host.remove()
    setCurrentProfile({
      id: 2,
      name: 'Shared',
      is_owner: false,
      visibility: 'household_view',
    } as never)
    expect(empty()).toBe('No badges earned yet.')
  })
})
