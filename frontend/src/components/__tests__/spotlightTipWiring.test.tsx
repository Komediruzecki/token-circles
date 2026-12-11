/**
 * The Spotlight component's side of tip placement: what it feeds placeTip, and when it scrolls.
 *
 * placeTip itself is covered in spotlightPlacement.test.ts. These pin the two things only the
 * component can get wrong: it must measure the tip it renders rather than assume a size, and it
 * must bring a step's target into view once, when the step starts, not again on every scroll.
 * The old one did both wrong: a 140px tip on a phone where the real one is about 207px, and a
 * scroll handler that pulled the page back to any target taller than the screen, so a user could
 * not scroll through it while its step was open.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  endSpotlight,
  setSpotlightActive,
  setSpotlightStep,
  setTourSteps,
} from '../../core/spotlightStore'
import Spotlight from '../Spotlight'
import type { SpotlightStep } from '../../core/spotlightStore'

const settle = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const PHONE = { width: 390, height: 844 }

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined
let scrollCalls: string[]
/** Where each scrollIntoView asked its target to land, by data-tour key. */
let scrollBlocks: Record<string, ScrollLogicalPosition | undefined>
const anchors: HTMLElement[] = []
const saved = { w: window.innerWidth, h: window.innerHeight }

/** jsdom has no layout: give an anchor the rect a phone would. */
const anchor = (key: string, r: { top: number; left: number; width: number; height: number }) => {
  const el = document.createElement('div')
  el.setAttribute('data-tour', key)
  el.getBoundingClientRect = () =>
    ({
      ...r,
      x: r.left,
      y: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      toJSON: () => r,
    }) as DOMRect
  document.body.appendChild(el)
  anchors.push(el)
  return el
}

const step = (key: string, placement: SpotlightStep['placement'] = 'bottom'): SpotlightStep => ({
  targetSelector: `[data-tour="${key}"]`,
  title: `Step on ${key}`,
  description: 'Copy long enough to wrap onto a few lines in a 320px tip.',
  placement,
})

/** The rendered tip: the element holding the step counter. */
const tipEl = (): HTMLElement => {
  const counter = Array.from(host!.querySelectorAll('div')).find((d) =>
    /^Step \d+ of \d+$/.test(d.textContent?.trim() ?? '')
  )
  return counter!.parentElement as HTMLElement
}

const start = (steps: SpotlightStep[]) => {
  setTourSteps(steps)
  setSpotlightStep(0)
  setSpotlightActive(true)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <Spotlight />, host)
}

beforeEach(() => {
  scrollCalls = []
  scrollBlocks = {}
  Element.prototype.scrollIntoView = function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions
  ) {
    const key = this.getAttribute('data-tour') ?? '?'
    scrollCalls.push(key)
    scrollBlocks[key] = typeof arg === 'object' ? arg.block : undefined
  }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: PHONE.width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: PHONE.height })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  for (const a of anchors.splice(0)) a.remove()
  endSpotlight()
  setSpotlightActive(false)
  setTourSteps([])
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: saved.w })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: saved.h })
  vi.restoreAllMocks()
  document.documentElement.style.scrollPaddingTop = ''
  document.documentElement.style.scrollPaddingBottom = ''
})

describe('Spotlight measures its tip', () => {
  it('places the tip by the height it measures, not a guessed one', async () => {
    // A full-width card ending at 640: 844 - 640 - 8 - 12 = 184px below. A 150px tip fits there,
    // the 247px fallback would not. So 'below' proves the measured height was used.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    anchor('card', { top: 340, left: 25, width: 340, height: 300 })
    start([step('card')])
    await settle(150)
    expect(tipEl().style.top).toBe(`${340 + 300 + 8}px`)
    // A phone: the tip is pinned 16px in, not centred under the card at 35px.
    expect(tipEl().style.left).toBe('16px')
  })

  it('centres the tip under its target on a wider screen', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    anchor('card', { top: 200, left: 600, width: 100, height: 40 })
    start([step('card')])
    await settle(150)
    expect(tipEl().style.top).toBe('248px')
    expect(tipEl().style.left).toBe('490px')
  })

  it('falls back to a tall tip when it cannot measure one', async () => {
    // jsdom lays nothing out, so offsetHeight is 0 here, as it would be for an unrendered tip.
    // 184px below is not enough for the 247px fallback; 340 - 8 - 247 = 85 above is fine.
    anchor('card', { top: 340, left: 25, width: 340, height: 300 })
    start([step('card')])
    await settle(150)
    expect(tipEl().style.top).toBe(`${340 - 8 - 247}px`)
  })
})

describe('Spotlight narrows its tip beside a wide target', () => {
  it('sets the narrower width beside a target with no room for the tip as it is', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(227)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    // The Progress tour's circle list at 1280x800: 252px to its left.
    anchor('circles', { top: 24, left: 272, width: 976, height: 752 })
    start([step('circles', 'top')])
    await settle(150)
    expect(tipEl().style.width).toBe('252px')
    expect(tipEl().style.left).toBe('12px')
  })

  it('keeps the tip as it is where its content would overflow the narrower width', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(227)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    // Buttons that need 300px: wider than the tip at any width under its own.
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return parseFloat(this.style.width) || 320
    })
    anchor('circles', { top: 24, left: 272, width: 976, height: 752 })
    start([step('circles', 'top')])
    await settle(150)
    expect(tipEl().style.width).toBe('')
  })

  it('sets no width where the tip fits as it is, and drops one set before', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    anchor('circles', { top: 24, left: 272, width: 976, height: 752 })
    anchor('card', { top: 200, left: 600, width: 100, height: 40 })
    start([step('circles', 'top'), step('card')])
    await settle(150)
    expect(tipEl().style.width).toBe('252px')
    setSpotlightStep(1)
    await settle(150)
    expect(tipEl().style.width).toBe('')
    expect(tipEl().style.left).toBe('490px')
  })
})

describe('Spotlight scrolls a target into view once per step', () => {
  it('does not pull the page back when the user scrolls during a step', async () => {
    // Taller than the screen, so it can never sit 80px clear of both edges.
    anchor('tall', { top: -200, left: 25, width: 340, height: 1200 })
    start([step('tall')])
    await settle(150)
    const atStart = scrollCalls.length
    expect(atStart).toBeGreaterThan(0)
    for (let i = 0; i < 3; i++) window.dispatchEvent(new Event('scroll'))
    await settle(50)
    expect(scrollCalls.length).toBe(atStart)
  })

  it('still repositions the tip on scroll', async () => {
    const el = anchor('card', { top: 100, left: 95, width: 200, height: 100 })
    start([step('card')])
    await settle(150)
    expect(tipEl().style.top).toBe(`${100 + 100 + 8}px`)
    el.getBoundingClientRect = () =>
      ({ top: 60, left: 95, width: 200, height: 100, right: 295, bottom: 160 }) as DOMRect
    window.dispatchEvent(new Event('scroll'))
    await settle(20)
    expect(tipEl().style.top).toBe(`${60 + 100 + 8}px`)
  })

  it('scrolls again for the next step’s target', async () => {
    anchor('first', { top: 900, left: 25, width: 340, height: 100 })
    anchor('second', { top: 1400, left: 25, width: 340, height: 100 })
    start([step('first'), step('second')])
    await settle(150)
    expect(scrollCalls).toContain('first')
    setSpotlightStep(1)
    await settle(150)
    expect(scrollCalls).toContain('second')
  })

  it('leaves a target that is already in view where it is', async () => {
    anchor('card', { top: 200, left: 25, width: 340, height: 100 })
    start([step('card')])
    await settle(150)
    expect(scrollCalls).toEqual([])
  })
})

/*
 * Where a target lands. Centring one taller than the screen opened it at its middle, with its
 * heading scrolled off the top: Retirement's assumptions at both widths, the category list and
 * Holdings on a phone. One that does not fit now opens at its top; one that fits stays centred.
 */
describe('Spotlight opens a target that does not fit at its top', () => {
  it('scrolls a target taller than the screen to its start', async () => {
    anchor('tall', { top: 300, left: 25, width: 340, height: 1200 })
    start([step('tall')])
    await settle(150)
    expect(scrollBlocks.tall).toBe('start')
  })

  it('centres a target that fits on the screen', async () => {
    anchor('card', { top: 900, left: 25, width: 340, height: 300 })
    start([step('card')])
    await settle(150)
    expect(scrollBlocks.card).toBe('center')
  })

  it('does not count the strip kept clear for the menu button as room', async () => {
    // A phone keeps 48px under the root's scroll-padding-top for the menu button, so an 820px
    // target fits the 844px screen but not the 796px left under the button. Centred, its top
    // would sit 36px down, under the button.
    document.documentElement.style.scrollPaddingTop = '48px'
    anchor('almost', { top: 600, left: 25, width: 340, height: 820 })
    start([step('almost')])
    await settle(150)
    expect(scrollBlocks.almost).toBe('start')
  })

  it('does not count the strip kept clear for the quick add button as room either', async () => {
    // The root keeps 96px above the bottom edge for the quick add button too, so a 750px target
    // fits under the menu button's strip (796px) but not between the two (700px). Centred there,
    // its top would sit 25px above that room, under the menu button.
    document.documentElement.style.scrollPaddingTop = '48px'
    document.documentElement.style.scrollPaddingBottom = '96px'
    anchor('between', { top: 600, left: 25, width: 340, height: 750 })
    start([step('between')])
    await settle(150)
    expect(scrollBlocks.between).toBe('start')
  })
})

describe('Spotlight keeps the tip off the start of a tall target', () => {
  it('covers a target taller than the screen from the bottom on a phone', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(207)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320)
    document.documentElement.style.scrollPaddingTop = '48px'
    // Where Holdings lands once scrolled to its start: its heading is at about y 77.
    anchor('holdings', { top: 48, left: 14, width: 362, height: 867 })
    start([step('holdings', 'top')])
    await settle(150)
    expect(tipEl().style.top).toBe(`${844 - 12 - 207}px`)
  })
})
