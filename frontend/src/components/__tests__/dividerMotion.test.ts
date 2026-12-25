/**
 * The motion of the section lines (components/dividerMotion.ts): when a line plays, that only one
 * spark runs at a time, and that nothing moves for someone who asked for less motion.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as DividerMotion from '../dividerMotion'

let motion: typeof DividerMotion
let reduced = false
let see: (el: Element, inside: boolean) => void
let runs: { el: Element; finish: () => void }[]

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  reduced = false
  runs = []
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced, media: query }))
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        see = (target, isIntersecting) => {
          callback(
            [{ target, isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver
          )
        }
      }
      observe() {}
      unobserve() {}
    }
  )
  Element.prototype.animate = function (this: Element) {
    let finish = () => {}
    const animation = {
      onfinish: null as (() => void) | null,
      oncancel: null,
      finished: new Promise<void>((resolve) => {
        finish = () => {
          animation.onfinish?.()
          resolve()
        }
      }),
    }
    runs.push({ el: this, finish })
    return animation as unknown as Animation
  }
  motion = await import('../dividerMotion')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'animate')
})

const lineOf = (width: number) => {
  const el = document.createElement('div')
  Object.defineProperty(el, 'clientWidth', { value: width })
  return el
}
const wideLine = () => lineOf(600)

const sparks = () => runs.filter(({ el }) => el.className === 'tc-traveller')

describe('the arc', () => {
  it('starts and ends on its base line and is highest in the middle', () => {
    expect(motion.curveAt(0, 600)).toMatchObject({ x: 0, y: motion.LINE_Y0 })
    expect(motion.curveAt(1, 600)).toMatchObject({ x: 600, y: motion.LINE_Y0 })
    const top = motion.curveAt(0.5, 600)
    expect(top).toMatchObject({ x: 300, y: motion.LINE_Y0 - motion.LINE_BOW })
    expect(top.a).toBeCloseTo(0)
  })
})

describe('a line', () => {
  it('waits for its page to settle, then plays once', () => {
    const el = wideLine()
    const reveal = vi.fn()
    const leave = motion.watchLine(el, { reveal })
    see(el, true)
    expect(reveal).not.toHaveBeenCalled()
    motion.settleLines()
    see(el, false)
    see(el, true)
    expect(reveal).toHaveBeenCalledOnce()
    leave()
  })

  it('plays after 1.8 s on a page that never says it has settled', () => {
    const el = wideLine()
    const reveal = vi.fn()
    const leave = motion.watchLine(el, { reveal })
    see(el, true)
    vi.advanceTimersByTime(1800)
    expect(reveal).toHaveBeenCalledOnce()
    leave()
  })

  it("waits again on the next page, whose lines come after the last page's have gone", () => {
    const first = wideLine()
    const leave = motion.watchLine(first, { reveal: () => {} })
    motion.settleLines()
    leave()
    const next = wideLine()
    const reveal = vi.fn()
    const leaveNext = motion.watchLine(next, { reveal })
    see(next, true)
    expect(reveal).not.toHaveBeenCalled()
    leaveNext()
  })

  it('sends its spark again about every 20 s while in view, and not once it has left', () => {
    const el = wideLine()
    const again = vi.fn()
    const leave = motion.watchLine(el, { reveal: () => {}, again })
    see(el, true)
    vi.advanceTimersByTime(18_000)
    expect(again).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(23_000)
    expect(again).toHaveBeenCalledTimes(2)
    see(el, false)
    vi.advanceTimersByTime(60_000)
    expect(again).toHaveBeenCalledTimes(2)
    leave()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the spark', () => {
  it('runs alone: a second line waits until the first has arrived', async () => {
    const [one, two] = [wideLine(), wideLine()]
    motion.runAlong(one, 1)
    motion.runAlong(two, 1)
    expect(sparks()).toHaveLength(1)
    sparks()[0]!.finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(one.querySelector('.tc-traveller')).toBeNull()
    expect(one.querySelector('.tc-glint')).not.toBeNull()
    motion.runAlong(two, 1)
    expect(sparks()).toHaveLength(2)
  })

  it('has no line to run along where the stylesheet leaves it out', () => {
    const least = /@container \(max-width: ([\d.]+)px\)/.exec(
      readFileSync(resolve(__dirname, '../OrbitalDivider.module.css'), 'utf8')
    )
    expect(Math.ceil(Number(least?.[1]))).toBe(motion.LINE_MIN)
    motion.runAlong(lineOf(motion.LINE_MIN - 1), 1)
    expect(sparks()).toHaveLength(0)
    motion.runAlong(lineOf(motion.LINE_MIN), 1)
    expect(sparks()).toHaveLength(1)
  })

  // On a phone a tail of 150 px stood off the line like a second one.
  it.each([320, 640, 1280])('keeps its straight tail on a line of %i px', (width) => {
    const line = lineOf(width)
    motion.runAlong(line, 1)
    const tail = parseFloat(line.querySelector<HTMLElement>('.tc-traveller-tail')!.style.maxWidth)
    for (const at of [0.3, 0.5, 0.7, 1]) {
      const head = motion.curveAt(at, width)
      const end = { x: head.x - tail * Math.cos(head.a), y: head.y - tail * Math.sin(head.a) }
      expect(Math.abs(end.y - motion.curveAt(end.x / width, width).y)).toBeLessThan(1)
    }
  })

  it('does not run under reduced motion or on a hidden page', () => {
    reduced = true
    motion.runAlong(wideLine(), 1)
    reduced = false
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    motion.runAlong(wideLine(), 1)
    hidden.mockRestore()
    expect(runs).toHaveLength(0)
  })
})
