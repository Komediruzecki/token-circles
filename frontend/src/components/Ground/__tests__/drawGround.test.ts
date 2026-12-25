/**
 * What the page does with the drawn ground (drawGround.ts): it is shown once its picture is there,
 * the still picture stands in when it cannot be drawn or not any longer, and a theme made ready behind
 * and then not taken is drawn all the same when it is chosen later.
 *
 * The worker and the canvases are stand-ins: jsdom draws nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdGround, prepareGround, swapGround } from '../../../core/ground'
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
})
