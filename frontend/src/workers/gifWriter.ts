/// <reference lib="webworker" />
/* eslint-disable no-restricted-globals, sonarjs/post-message -- Dedicated Web Worker only exchanges typed messages with its spawning same-origin module. */

import { applyPalette, GIFEncoder, quantize } from 'gifenc'
import type { GifStream, RgbColor } from 'gifenc'

export type GifWorkerIn =
  | {
      type: 'init'
      width: number
      height: number
      pinned: RgbColor[]
      sampleRgba: ArrayBuffer
    }
  | {
      type: 'frame'
      index: number
      delayMs: number
      rgba: ArrayBuffer
    }
  | { type: 'finish' }

export type GifWorkerOut =
  | { type: 'ready' }
  | { type: 'ack'; index: number }
  | { type: 'done'; buffer: ArrayBuffer }
  | { type: 'error'; message: string }

const TRANSPARENT_INDEX = 255

let gif: GifStream | null = null
let palette: RgbColor[] = []
let prevIndexed: Uint8Array | null = null
let frameW = 0
let frameH = 0

function sameRgb(a: RgbColor, b: RgbColor): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

function buildGlobalPalette(pinned: readonly RgbColor[], sampleRgba: Uint8Array): RgbColor[] {
  const out: RgbColor[] = []
  for (const c of pinned) {
    if (out.length >= 255) break
    if (!out.some((e) => sameRgb(e, c))) out.push([c[0], c[1], c[2]])
  }
  const remaining = Math.max(1, 255 - out.length)
  const q = quantize(sampleRgba, remaining, { format: 'rgb565' })
  for (const c of q) {
    if (out.length >= 255) break
    const rgb: RgbColor = [c[0], c[1], c[2]]
    if (!out.some((e) => sameRgb(e, rgb))) out.push(rgb)
  }
  while (out.length < 256) {
    out.push([0, 0, 0])
  }
  return out
}

self.addEventListener('message', (event: MessageEvent<GifWorkerIn>) => {
  try {
    const msg = event.data
    if (msg.type === 'init') {
      frameW = msg.width
      frameH = msg.height
      palette = buildGlobalPalette(msg.pinned, new Uint8Array(msg.sampleRgba))
      gif = GIFEncoder({ auto: true, initialCapacity: 256 * 1024 })
      prevIndexed = null
      self.postMessage({ type: 'ready' } satisfies GifWorkerOut)
      return
    }

    if (msg.type === 'frame') {
      if (!gif) throw new Error('GIF encoder not initialized')
      const rgba = new Uint8Array(msg.rgba)
      // Map only against the 255 real colours (slot 255 is reserved for unchanged delta transparency)
      const indexed = applyPalette(rgba, palette.slice(0, TRANSPARENT_INDEX), 'rgb565')
      const prev = prevIndexed
      if (msg.index === 0 || prev === null) {
        gif.writeFrame(indexed, frameW, frameH, {
          palette,
          delay: msg.delayMs,
          repeat: 0,
          transparent: false,
          dispose: 1,
        })
        prevIndexed = indexed
      } else {
        const delta = new Uint8Array(indexed.length)
        for (let i = 0; i < indexed.length; i++) {
          delta[i] = indexed[i] === prev[i] ? TRANSPARENT_INDEX : indexed[i]!
        }
        gif.writeFrame(delta, frameW, frameH, {
          delay: msg.delayMs,
          transparent: true,
          transparentIndex: TRANSPARENT_INDEX,
          dispose: 1,
        })
        prevIndexed = indexed
      }
      self.postMessage({ type: 'ack', index: msg.index } satisfies GifWorkerOut)
      return
    }

    if (msg.type === 'finish') {
      if (!gif) throw new Error('GIF encoder not initialized')
      gif.finish()
      const bytes = gif.bytes()
      const copy = bytes.slice()
      gif = null
      prevIndexed = null
      self.postMessage({ type: 'done', buffer: copy.buffer } satisfies GifWorkerOut, [copy.buffer])
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'GIF encoding failed'
    self.postMessage({ type: 'error', message } satisfies GifWorkerOut)
  }
})
