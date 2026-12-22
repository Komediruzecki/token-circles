import { ensureCardFonts } from '../card/fonts'
import { CARD_SHAPES } from '../card/shape'
import { cardCopy, phoneCopy } from '../copy'
import { CARD_PALETTES, hexToRgbTuple } from '../tones'
import type { RgbColor } from 'gifenc'
import type { GifWorkerIn, GifWorkerOut } from '../../../workers/gifWriter'
import type { CardShape } from '../card/shape'
import type { TokenFaceSpec } from '../faces'
import type { CardInput, CardLayoutModel } from '../model'
import type { LoopTimeline } from '../tray/timeline'
import type { TrayRenderer } from '../tray/types'

const MAX_GIF_BYTES = 5 * 1024 * 1024

function toRgb(hex: string): RgbColor {
  const [r, g, b] = hexToRgbTuple(hex)
  return [r, g, b]
}

function pinnedColorsFor(input: CardInput): RgbColor[] {
  const pal = CARD_PALETTES[input.theme]
  const unique = new Set<string>([
    pal.ground,
    pal.ink,
    pal.secondary,
    pal.keptHeadline,
    pal.shortHeadline,
    ...pal.metals,
    ...pal.inks,
    pal.wellFloor,
    pal.wellShade,
    pal.wellLit,
    pal.shadow,
  ])
  return [...unique].map(toRgb)
}

async function encodeAtScale(
  input: CardInput,
  timeline: LoopTimeline,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  shape: CardShape,
  scale: number,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const spec = CARD_SHAPES[shape]
  const width = Math.round(spec.w * scale)
  const height = Math.round(spec.h * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Could not open canvas for GIF export.')

  const schedule = timeline.gifSchedule()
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
        const frame = timeline.at(item.timeMs)
        tray.setTheme(input.theme)
        tray.setFaces(faces)
        spec.paint(ctx, input, frame, tray, scale)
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

    const sampleTimes = timeline.mode === 'month-year' ? [0, 2900, 4200] : [0, 2700, 4500]
    const frameBytes = width * height * 4
    const combined = new Uint8Array(frameBytes * sampleTimes.length)
    sampleTimes.forEach((ms, i) => {
      tray.setTheme(input.theme)
      tray.setFaces(faces)
      spec.paint(ctx, input, timeline.at(ms), tray, scale)
      const data = ctx.getImageData(0, 0, width, height).data
      combined.set(data, i * frameBytes)
    })

    worker.postMessage(
      {
        type: 'init',
        width,
        height,
        pinned: pinnedColorsFor(input),
        sampleRgba: combined.buffer,
      } satisfies GifWorkerIn,
      [combined.buffer]
    )
  })
}

/**
 * Export an 8.00s endless-looping GIF (`960x720` landscape or `720x900` portrait, with a smaller
 * automatic fallback if the encoded size exceeds 5 MB).
 */
export async function exportCardGif(
  input: CardInput,
  layout: CardLayoutModel,
  timeline: LoopTimeline,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
  shape: CardShape = 'landscape'
): Promise<Blob> {
  const spec = CARD_SHAPES[shape]
  const sample =
    shape === 'portrait'
      ? `${phoneCopy(input, layout, false).claim} ${layout.rows.map((r) => r.label).join(' ')}`
      : `${cardCopy(input, layout).leftHeadline} ${cardCopy(input, layout).rightHeadline} ${layout.rows.map((r) => r.label).join(' ')}`
  await ensureCardFonts(sample)

  const first = await encodeAtScale(
    input,
    timeline,
    tray,
    faces,
    shape,
    spec.gifScale,
    onProgress,
    signal
  )
  if (first.size <= MAX_GIF_BYTES || signal.aborted) {
    return first
  }
  onProgress(0.05)
  return await encodeAtScale(
    input,
    timeline,
    tray,
    faces,
    shape,
    spec.gifFallbackScale,
    onProgress,
    signal
  )
}
