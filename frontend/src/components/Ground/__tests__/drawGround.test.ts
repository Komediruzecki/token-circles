/**
 * What the page does with the drawn ground (drawGround.ts): it is shown once its picture is there,
 * the still picture stands in when it cannot be drawn or not any longer, and a theme made ready behind
 * and then not taken is drawn all the same when it is chosen later.
 *
 * The worker and the canvases are stand-ins: jsdom draws nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composeOn, holdGround, prepareGround, swapGround } from '../../../core/ground'
import { stampTheme } from '../../../core/screenTheme'
import { drawGround } from '../drawGround'
import { createGroundLoop } from '../groundLoop'
import type { GroundAnswer, GroundMessage } from '../groundWorker'

/** The worker made last. */
let worker: GroundWorker

class GroundWorker {
  heard: GroundMessage[] = []
  ended = false
  onmessage: ((e: { data: GroundAnswer }) => void) | null = null
  postMessage(message: GroundMessage) {
    this.heard.push(message)
  }
  terminate() {
    this.ended = true
  }
  says(data: GroundAnswer) {
    this.onmessage?.({ data })
  }
}

const root = document.documentElement
const canvases = () => [...document.querySelectorAll('canvas')]
const told = () => new Promise((resolve) => setTimeout(resolve))

let stop: () => void

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal(
    'Worker',
    vi.fn(function made() {
      worker = new GroundWorker()
      return worker
    })
  )
  vi.stubGlobal('WebGL2RenderingContext', vi.fn())
  Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', {
    configurable: true,
    value: () => ({}),
  })
  stampTheme('dark')
  stop = drawGround()
})

afterEach(() => {
  stop()
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen')
  vi.unstubAllGlobals()
  root.removeAttribute('data-lit')
  root.removeAttribute('data-theme')
  root.removeAttribute('data-scheme')
})

describe('the drawn ground', () => {
  it('leaves the still picture lit once the graphics chip lets go of it', () => {
    worker.says('drawn')
    expect(canvases()).toHaveLength(2)
    expect(root.hasAttribute('data-lit')).toBe(false)
    worker.says('none')
    expect(canvases()).toEqual([])
    expect(root.hasAttribute('data-lit')).toBe(true)
    expect(worker.ended).toBe(true)
  })

  it('holds no theme change up when that happens while its picture is made ready', async () => {
    const ready = prepareGround('dusk')
    worker.says('none')
    await ready
    swapGround()
    expect(canvases()).toEqual([])
  })

  it('draws a theme made ready before and not taken then', async () => {
    const ready = prepareGround('dusk')
    worker.says('prepared')
    await ready
    // Another one was chosen meanwhile, so the picture behind was never swapped in.
    worker.heard.length = 0
    stampTheme('dusk')
    await told()
    expect(worker.heard).toEqual([{ place: 1 }])
  })

  it('leaves the change to the swap while the page is held for it', async () => {
    const ready = prepareGround('dusk')
    worker.says('prepared')
    await ready
    worker.heard.length = 0
    const release = holdGround()
    stampTheme('dusk')
    await told()
    expect(worker.heard).toEqual([])
    swapGround()
    expect(worker.heard).toEqual([{ swap: true }])
    release()
  })
})

/** The page `y` px down, as a browser says it: its blocks stand that much higher in the window. */
let down = 0
const scrollTo = (y: number) => {
  down = y
  window.dispatchEvent(new Event('scroll'))
}
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

/** The Dashboard's month line, whose top stands 200 px down the page, in a block that starts at 150. */
function monthLine() {
  const at = (top: number, height: number) => () => new DOMRect(100, top - down, 800, height)
  const box = document.createElement('div')
  const line = document.createElement('div')
  box.getBoundingClientRect = at(150, 80)
  line.getBoundingClientRect = at(200, 24)
  return { box, line, today: () => 0.5 }
}

describe('while the page scrolls', () => {
  let leave: () => void

  beforeEach(async () => {
    down = 0
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => down)
    leave = composeOn(monthLine())
    await nextFrame()
  })

  afterEach(() => {
    leave()
    vi.restoreAllMocks()
  })

  it('stands still: the page says nothing to it', async () => {
    expect(worker.heard.at(-1)?.stage?.on).toBe(true)
    worker.heard.length = 0
    for (const y of [40, 160, 420, 900]) {
      scrollTo(y)
      await nextFrame()
    }
    expect(worker.heard).toEqual([])
  })

  it('stands where it stood when the line is looked at again further down', async () => {
    const atTheTop = worker.heard.at(-1)?.stage
    scrollTo(420)
    await nextFrame()
    leave()
    await nextFrame()
    leave = composeOn(monthLine())
    await nextFrame()
    expect(worker.heard.at(-1)?.stage).toEqual(atTheTop)
  })
})

describe('the drawing loop', () => {
  it('says so when the graphics chip lets go of its canvas', () => {
    // A WebGL2 whose every call succeeds and draws nothing.
    const gl = new Proxy(
      {},
      {
        get: (_, name) => (name === 'getParameter' ? () => 'A graphics chip' : () => ({})),
      }
    )
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as WebGL2RenderingContext)
    const lost = vi.fn()
    const loop = createGroundLoop(canvas, { now: () => 0, frame: () => 1 }, () => {}, lost)
    expect(loop).not.toBeNull()
    expect(lost).not.toHaveBeenCalled()
    canvas.dispatchEvent(new Event('webglcontextlost'))
    expect(lost).toHaveBeenCalledOnce()
  })

  it('draws one place on a page with a month line, however high the line stands', () => {
    // How much of the place on the line shows, over the one every other page has.
    let blend = -1
    const calls: Record<string, unknown> = {
      getParameter: () => 'A graphics chip',
      getUniformLocation: (_: unknown, name: string) => name,
      uniform1f: (name: string, value: number) => {
        if (name === 'uStageBlend') blend = value
      },
    }
    const gl = new Proxy({}, { get: (_, name) => calls[String(name)] ?? (() => ({})) })
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as WebGL2RenderingContext)
    const loop = createGroundLoop(
      canvas,
      { now: () => 0, frame: () => 1 },
      () => {},
      () => {}
    )
    const line = { on: true, x0: 100, x1: 900, today: 500, band: 20 }
    for (const y0 of [20, 215]) {
      loop?.({ place: 0, size: { w: 10, h: 10, dpr: 1 }, stage: { ...line, y0 }, lit: true })
      expect(blend, `a line ${String(y0)} px down`).toBe(1)
    }
  })
})
