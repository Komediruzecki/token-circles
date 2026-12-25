/**
 * A sheet that grows or shrinks (glide.ts): on the first frame everything in it is drawn where it stood, and
 * on the last where it belongs. jsdom lays nothing out, so the heights here are invented and the test plays
 * the browser that measures them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOVE } from '../../../core/motion'
import { glide } from '../glide'

type Part = 'ground' | 'head' | 'body' | 'foot'
interface Moved {
  part: Part
  frames: Keyframe[]
  cancel: ReturnType<typeof vi.fn>
}

let sheet: HTMLElement
let parts: Record<Part, HTMLElement>
let moved: Moved[]
let stop: () => void
/** The sheet's box, and what the browser says once it has changed. */
let box: { top: number; bottom: number }
let measured: () => void
/** What an element's running movement does to it, as getComputedStyle has it. */
let shifts: Map<Element, number>

beforeEach(() => {
  moved = []
  shifts = new Map()
  sheet = document.createElement('div')
  parts = {} as Record<Part, HTMLElement>
  for (const part of ['ground', 'head', 'body', 'foot'] as const)
    parts[part] = sheet.appendChild(document.createElement('div'))
  document.body.append(sheet)
  Object.defineProperty(sheet, 'offsetTop', { get: () => box.top })
  Object.defineProperty(sheet, 'offsetHeight', { get: () => box.bottom - box.top })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(told: () => void) {
        measured = told
      }
      observe = () => {}
      disconnect = () => {}
    }
  )
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m42: number
      constructor(transform: string) {
        this.m42 = Number(/translateY\((.*)px\)/.exec(transform)?.[1])
      }
    }
  )
  const own = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    const shift = shifts.get(el)
    return shift === undefined
      ? own(el)
      : ({ transform: `translateY(${String(shift)}px)` } as CSSStyleDeclaration)
  })
  HTMLElement.prototype.animate = function animate(this: HTMLElement, frames, timing) {
    expect(timing).toBe(MOVE.slide)
    const part = (Object.keys(parts) as Part[]).find((name) => parts[name] === this)!
    const cancel = vi.fn()
    moved.push({ part, frames: frames as Keyframe[], cancel })
    return { cancel } as unknown as Animation
  }
})
afterEach(() => {
  stop()
  sheet.remove()
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function open(top: number, bottom: number): void {
  box = { top, bottom }
  stop = glide(sheet, () => parts)
  measured()
}

function become(top: number, bottom: number): void {
  moved = []
  box = { top, bottom }
  measured()
}
/** Where a part's own frame puts it: how far down from its place, and how much of its height it has. */
const start = (part: Part) => {
  const from = moved.find((one) => one.part === part)?.frames[0]
  const transform = (from?.transform as string | undefined) ?? ''
  return {
    down: Number(/translateY\((.*?)px\)/.exec(transform)?.[1] ?? 0),
    stretch: Number(/scaleY\((.*?)\)/.exec(transform)?.[1] ?? 1),
    hidden: Number(/inset\(0 0 (.*?)px\)/.exec((from?.clipPath as string) ?? '')?.[1] ?? 0),
  }
}
/** The sheet as the first frame draws it: the ends of its ground, its head's top and its foot's bottom. */
const drawn = () => {
  const ground = start('ground')
  const top = box.top + ground.down
  return {
    top,
    bottom: Math.round((top + (box.bottom - box.top) * ground.stretch) * 1000) / 1000,
    head: box.top + start('head').down,
    foot: box.bottom + start('foot').down,
  }
}

describe.each([
  ['a phone, whose foot is its own', [500, 844], [120, 844]],
  ['a PC, where its top stands still', [80, 380], [80, 700]],
  ['the middle of a window', [300, 500], [200, 600]],
] as const)('on %s', (_, low, high) => {
  it.each([
    ['grows', low, high],
    ['shrinks', high, low],
  ])('%s from where it stood to where it belongs', (__, from, to) => {
    open(from[0], from[1])
    expect(moved).toEqual([])
    become(to[0], to[1])
    expect(drawn()).toEqual({ top: from[0], bottom: from[1], head: from[0], foot: from[1] })
    // The questions go with the head, and what is new under them is not seen through the foot.
    expect(start('body').down).toBe(start('head').down)
    const more = to[1] - to[0] - (from[1] - from[0])
    expect(start('body').hidden).toBe(Math.max(0, more))
    for (const { frames } of moved) expect(frames.at(-1)?.transform).toBe('none')
  })
})

it('leaves the end that stands still alone', () => {
  open(500, 844)
  become(120, 844)
  expect(moved.map(({ part }) => part)).not.toContain('foot')
  stop()
  open(80, 380)
  become(80, 700)
  expect(moved.map(({ part }) => part)).not.toContain('head')
})

it('turns round in the middle of a movement, from where it is drawn then', () => {
  open(500, 844)
  become(100, 844)
  const first = moved
  // Halfway up, its top 200 px under its place.
  shifts.set(parts.head, 200)
  become(500, 844)
  expect(drawn()).toMatchObject({ top: 300, head: 300, bottom: 844, foot: 844 })
  for (const { cancel } of first) expect(cancel).toHaveBeenCalledOnce()
})

it('is at once where the keyboard or a turned phone leaves it, and goes on from there', () => {
  open(500, 844)
  box = { top: 200, bottom: 508 }
  window.dispatchEvent(new Event('resize'))
  measured()
  expect(moved).toEqual([])
  become(100, 508)
  expect(drawn()).toMatchObject({ top: 200, foot: 508 })
})

it('goes there at once for someone who asked for less motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  open(500, 844)
  become(100, 844)
  expect(moved).toEqual([])
})
