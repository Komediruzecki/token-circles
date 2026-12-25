/// <reference lib="webworker" />
/**
 * The ground drawn in a worker on OffscreenCanvases, so its first light and its easing never take a
 * frame from the page. The page sends what changed (GroundInput, groundLoop.ts).
 *
 * There are two canvases: the one on screen, and one behind it where the next theme's place is drawn
 * before it is swapped in, so the picture on screen never changes under the old page.
 */
import { createGroundLoop } from './groundLoop'
import type { GroundInput } from './groundLoop'

/** What the page sends: the two canvases once, and from then on what changed. */
export type GroundMessage = GroundInput & { sheets?: OffscreenCanvas[] }

/**
 * The picture in front is drawn; the one behind is ready; there is none behind; nothing can draw, or
 * not any longer.
 */
export type GroundAnswer = 'drawn' | 'prepared' | 'alone' | 'none'

declare const self: DedicatedWorkerGlobalScope

type Loop = NonNullable<ReturnType<typeof createGroundLoop>>
const loops: Loop[] = []
let front = 0
/** Everything the canvas in front was told, which the one behind starts from. */
let state: GroundInput = {}

const answer = (what: GroundAnswer) => {
  self.postMessage(what)
}

const clock = {
  now: () => self.performance.now(),
  frame: (draw: (t: number) => void) =>
    typeof self.requestAnimationFrame === 'function'
      ? self.requestAnimationFrame(draw)
      : self.setTimeout(() => {
          draw(self.performance.now())
        }, 16),
}

self.onmessage = (e: MessageEvent<GroundMessage>) => {
  const { sheets, prepare, swap, ...change } = e.data
  for (const [i, sheet] of (sheets ?? []).entries()) {
    const loop = createGroundLoop(
      sheet,
      clock,
      () => {
        answer(i === front ? 'drawn' : 'prepared')
      },
      () => {
        answer('none')
      }
    )
    if (loop) loops.push(loop)
    else if (i === front) {
      answer('none')
      return
    }
  }
  const behind = loops.at(1 - front)
  if (prepare !== undefined) {
    if (behind) behind({ ...state, place: prepare, lit: true, visible: true })
    else answer('alone')
    return
  }
  if (swap) {
    if (behind) front = 1 - front
    return
  }
  state = { ...state, ...change }
  loops.at(front)?.(change)
}
