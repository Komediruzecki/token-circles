/// <reference lib="webworker" />
/**
 * Prototype only: the ground drawn in a worker on an OffscreenCanvas, so its first light and its
 * easing never take a frame from the page. The page sends what changed (groundLoop.ts GroundInput).
 */
import { createGroundLoop } from './groundLoop'
import type { GroundInput } from './groundLoop'

declare const self: DedicatedWorkerGlobalScope

type Loop = NonNullable<ReturnType<typeof createGroundLoop>>
// Two canvases: the one on screen, and one behind it where a new look is drawn before it is
// swapped in (inside the look change's transition), so the picture on screen never changes under
// the old page.
const loops: Loop[] = []
let active = 0
let state: GroundInput = {}

const clock = {
  now: () => self.performance.now(),
  frame: (cb: (t: number) => void) =>
    typeof self.requestAnimationFrame === 'function'
      ? self.requestAnimationFrame(cb)
      : self.setTimeout(() => {
          cb(self.performance.now())
        }, 16),
  cancel: (id: number) => {
    if (typeof self.cancelAnimationFrame === 'function') self.cancelAnimationFrame(id)
    else self.clearTimeout(id)
  },
}

self.onmessage = (
  e: MessageEvent<
    GroundInput & {
      canvas?: OffscreenCanvas
      canvas2?: OffscreenCanvas
      prepare?: number
      swap?: boolean
    }
  >
) => {
  const { canvas, canvas2, prepare, swap, ...input } = e.data
  if (canvas) {
    const front = createGroundLoop(canvas, clock, (kind) => {
      if (active === 0) self.postMessage(kind === 'first' ? 'drawn' : 'look-drawn')
      else self.postMessage('prepared')
    })
    if (!front) {
      self.postMessage('nogl')
      return
    }
    loops[0] = front
    if (canvas2) {
      const back = createGroundLoop(canvas2, clock, (kind) => {
        if (active === 1) self.postMessage(kind === 'first' ? 'drawn' : 'look-drawn')
        else self.postMessage('prepared')
      })
      if (back) loops[1] = back
    }
  }
  if (prepare !== undefined) {
    const back = loops[1 - active]
    if (!back) {
      self.postMessage('prepared')
      return
    }
    // The canvas behind gets everything the one on screen has, the new look, at full light.
    back.input({ ...state, look: prepare, lit: true, visible: true, replay: false })
    return
  }
  if (swap) {
    if (loops[1 - active]) active = 1 - active
    return
  }
  state = { ...state, ...input, replay: false }
  loops[active]?.input(input)
}
