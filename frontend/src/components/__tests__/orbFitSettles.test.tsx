/**
 * The orb's fit has to settle: one keystroke, one fit, and a second look with nothing changed
 * finds the same fit.
 *
 * On an iPhone the app died with "RangeError: Maximum call stack size exceeded", deep in Solid's
 * effect scheduler, and the orb is the likely cause. It is mounted on every page (shut, it only
 * fades), so it is measured on every load. Its fit read the amount's width at whatever size the
 * amount was drawn at, divided by that size, and the effect that ran it also read the fit it wrote.
 * Text does not scale linearly with its font size (glyph advances snap to whole px), so a fit
 * chosen at 16 px could measure as wanting 14 px, and at 14 px as wanting 16 px again: the effect
 * re-ran itself until the stack ran out. The fit now measures the amount in a hidden gauge at each
 * size on the ramp, reads its own last result untracked, and comes out the same however many times
 * it runs.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuidedOrbit } from '../GuidedOrbit'
import styles from '../GuidedOrbit.module.css'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type { Account, Category } from '../../types/models'

function ready<T>(): QuickEntryList<T> {
  return {
    items: () => [],
    status: () => 'ready',
    profileId: () => 1,
    isCurrent: () => true,
    reload: vi.fn(),
  }
}

/** Past this many line measurements the fit is running away: stop it before the stack does. */
const RUNAWAY = 400

/**
 * Lines as a browser lays them out, with each glyph's advance snapped to a whole px (hinting):
 * a display-face amount is 0.6 em a glyph, so 10 glyphs are 120 px at 20 px, 100 at 16 and 80
 * (not 84) at 14. The labels are 12 px mono with 0.1 em of letter spacing.
 */
function lineBox(el: HTMLElement): { width: number; height: number } | null {
  const isAmount = el.classList.contains(styles.ringAmt)
  if (!isAmount && !el.classList.contains(styles.ringStep)) return null
  const px = parseFloat(el.style.fontSize) || (isAmount ? 20 : 12)
  // The amounts here are ASCII and one euro sign: a code unit is a glyph.
  const glyphs = (el.textContent ?? '').length
  if (isAmount) return { width: glyphs * Math.round(0.6 * px), height: Math.round(1.2 * px) }
  return { width: glyphs * Math.round(0.7 * px), height: Math.round(1.25 * px) }
}

let measured = 0
let observed: (() => void)[] = []
let fontsReady: () => void = () => {}
let host: HTMLDivElement
let dispose: (() => void) | undefined
const restore: (() => void)[] = []

function stub(target: object, key: PropertyKey, descriptor: PropertyDescriptor) {
  const before = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, ...descriptor })
  restore.push(() => {
    if (before) Object.defineProperty(target, key, before)
    else delete (target as Record<PropertyKey, unknown>)[key]
  })
}

beforeEach(() => {
  measured = 0
  observed = []
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  for (const [key, side] of [
    ['offsetWidth', 'width'],
    ['offsetHeight', 'height'],
  ] as const) {
    stub(HTMLElement.prototype, key, {
      get(this: HTMLElement) {
        const box = lineBox(this)
        if (!box) return 0
        if (++measured > RUNAWAY)
          throw new Error(`the orb's fit ran away: ${measured} measurements`)
        return box[side]
      },
    })
  }
  // The refits a late font and a resize start, run by hand.
  stub(globalThis, 'ResizeObserver', {
    value: class {
      constructor(callback: () => void) {
        observed.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  })
  stub(document, 'fonts', {
    value: {
      ready: new Promise<void>((resolve) => {
        fontsReady = resolve
      }),
    },
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  localStorage.clear()
  while (restore.length) restore.pop()!()
})

function mount() {
  const [open, setOpen] = createSignal(false)
  dispose = render(
    () => (
      <GuidedOrbit
        isOpen={open}
        onClose={() => setOpen(false)}
        categories={ready<Category>()}
        accounts={ready<Account>()}
        onSave={() => {}}
      />
    ),
    host
  )
  const amountLine = () =>
    host.querySelector<HTMLElement>(`.${styles.ringAmt}:not([aria-hidden="true"])`)!
  const ring = () => host.querySelector<SVGSVGElement>('svg[aria-hidden="true"]')!
  return {
    setOpen,
    /** The amount's size and the ring's, as drawn. */
    fit: () => `${amountLine().style.fontSize} in ${ring().getAttribute('width')}`,
    type: (keys: string) => {
      for (const key of keys) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      }
    },
  }
}

/** Every measurement pass reads each of the orb's lines; how many passes one change cost. */
function passesFor(change: () => void): number {
  const before = measured
  change()
  return measured - before
}

describe("the orb's fit", () => {
  it('measures a few times on mount, not until the stack runs out', () => {
    let error: unknown
    let passes = 0
    try {
      passes = passesFor(() => mount())
    } catch (e) {
      error = e
    }
    expect(error).toBeUndefined()
    expect(passes).toBeLessThan(20)
  })

  it('settles after each keystroke of an amount whose width snaps to whole px', () => {
    const m = mount()
    m.setOpen(true)
    const counts: number[] = []
    let error: unknown
    try {
      // "€12,345.67": 10 glyphs, 100 px at 16 px but 80 px at 14 px.
      for (const key of '12345.67')
        counts.push(
          passesFor(() => {
            m.type(key)
          })
        )
    } catch (e) {
      error = e
    }
    expect(error).toBeUndefined()
    for (const count of counts) expect(count).toBeLessThan(20)
    expect(m.fit()).toMatch(/^1[2-6]px in /)
  })

  it('keeps the same fit when a late font or a resize asks again with nothing changed', async () => {
    const m = mount()
    m.setOpen(true)
    m.type('12345.67')
    const settled = m.fit()
    const seen = new Set<string>()
    fontsReady()
    await Promise.resolve()
    await Promise.resolve()
    seen.add(m.fit())
    for (let round = 0; round < 6; round++) {
      for (const refit of observed) refit()
      seen.add(m.fit())
    }
    expect([...seen]).toEqual([settled])
  })

  it('still steps a long amount down to the floor and grows the ring past it', () => {
    const m = mount()
    m.setOpen(true)
    m.type('999999999.99')
    expect(m.fit()).toMatch(/^12px in /)
    expect(Number(m.fit().split(' in ')[1])).toBeGreaterThan(132)
  })

  it('keeps a short amount at 20 px in the usual 132 px ring', () => {
    const m = mount()
    m.setOpen(true)
    m.type('5')
    expect(m.fit()).toBe('20px in 132')
  })
})
