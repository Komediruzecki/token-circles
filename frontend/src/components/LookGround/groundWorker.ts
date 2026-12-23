/// <reference lib="webworker" />
/**
 * Prototype only: the ground drawn in a worker on an OffscreenCanvas, so its first light and its
 * easing never take a frame from the page. The page sends what changed (groundLoop.ts GroundInput).
 */
import { createGroundLoop } from './groundLoop'
import type { GroundInput } from './groundLoop'

declare const self: DedicatedWorkerGlobalScope

let loop: ReturnType<typeof createGroundLoop> = null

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

self.onmessage = (e: MessageEvent<GroundInput & { canvas?: OffscreenCanvas }>) => {
  const { canvas, ...input } = e.data
  if (canvas) {
    loop = createGroundLoop(canvas, clock, (kind) => {
      self.postMessage(kind === 'first' ? 'drawn' : 'look-drawn')
    })
    if (!loop) {
      self.postMessage('nogl')
      return
    }
  }
  loop?.input(input)
}
