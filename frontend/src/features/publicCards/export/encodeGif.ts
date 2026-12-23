import type { RgbColor } from 'gifenc'
import type { GifWorkerIn, GifWorkerOut } from '../../../workers/gifWriter'

const MAX_GIF_BYTES = 5 * 1024 * 1024

export interface LoopCard {
  width: number
  height: number
  scale: number
  fallbackScale: number
  schedule: readonly { timeMs: number; delayMs: number }[]
  pinned: readonly RgbColor[]
  sampleTimes: readonly number[]
  paint(ctx: CanvasRenderingContext2D, ms: number, scale: number): void
}

async function encodeOnce(
  card: LoopCard,
  scale: number,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const width = Math.round(card.width * scale)
  const height = Math.round(card.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Could not open canvas for GIF export.')

  const schedule = card.schedule
  const worker = new Worker(new URL('../../../workers/gifWriter.ts', import.meta.url), {
    type: 'module',
  })

  const cleanup = () => {
    worker.terminate()
  }

  return await new Promise<Blob>((resolve, reject) => {
    let aborted = false
    let settled = false
    let sent = 0
    let acked = 0
    const MAX_IN_FLIGHT = 2

    const fail = (err: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    const onAbort = () => {
      aborted = true
      fail(new DOMException('GIF export cancelled', 'AbortError'))
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })

    const pump = () => {
      if (aborted || settled) return
      while (sent < schedule.length && sent - acked < MAX_IN_FLIGHT) {
        const idx = sent
        const item = schedule[idx]!
        sent += 1
        card.paint(ctx, item.timeMs, scale)
        const rgba = ctx.getImageData(0, 0, width, height).data
        const copy = new Uint8Array(rgba.buffer.slice(0))
        worker.postMessage(
          {
            type: 'frame',
            index: idx,
            delayMs: item.delayMs,
            rgba: copy.buffer,
          } satisfies GifWorkerIn,
          [copy.buffer]
        )
      }
      if (acked === schedule.length) {
        worker.postMessage({ type: 'finish' } satisfies GifWorkerIn)
      }
    }

    worker.onerror = (ev) => {
      signal.removeEventListener('abort', onAbort)
      fail(new Error(ev.message || 'GIF worker failed'))
    }

    worker.onmessage = (event: MessageEvent<GifWorkerOut>) => {
      const msg = event.data
      if (msg.type === 'error') {
        signal.removeEventListener('abort', onAbort)
        fail(new Error(msg.message))
        return
      }
      if (msg.type === 'ready') {
        pump()
        return
      }
      if (msg.type === 'ack') {
        acked += 1
        onProgress(Math.min(0.98, acked / schedule.length))
        pump()
        return
      }
      if (msg.type === 'done') {
        signal.removeEventListener('abort', onAbort)
        if (!settled) {
          settled = true
          cleanup()
          onProgress(1)
          resolve(new Blob([msg.buffer], { type: 'image/gif' }))
        }
      }
    }

    const frameBytes = width * height * 4
    const combined = new Uint8Array(frameBytes * card.sampleTimes.length)
    card.sampleTimes.forEach((ms, i) => {
      card.paint(ctx, ms, scale)
      const data = ctx.getImageData(0, 0, width, height).data
      combined.set(data, i * frameBytes)
    })

    worker.postMessage(
      {
        type: 'init',
        width,
        height,
        pinned: [...card.pinned],
        sampleRgba: combined.buffer,
      } satisfies GifWorkerIn,
      [combined.buffer]
    )
  })
}

/**
 * Encode any `LoopCard` into an endless-looping GIF via the shared `gifWriter` worker, falling back
 * to `fallbackScale` automatically if the encoded file exceeds 5 MB.
 */
export async function encodeLoopGif(
  card: LoopCard,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const first = await encodeOnce(card, card.scale, onProgress, signal)
  if (first.size <= MAX_GIF_BYTES || signal.aborted) {
    return first
  }
  onProgress(0.05)
  return await encodeOnce(card, card.fallbackScale, onProgress, signal)
}
