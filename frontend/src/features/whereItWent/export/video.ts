import { ensureCardFonts } from '../card/fonts'
import { CARD_H, CARD_W } from '../card/geometry'
import { paintCard } from '../card/paintCard'
import { cardCopy } from '../copy'
import { LOOP_DURATION_MS } from '../tray/timeline'
import type { TokenFaceSpec } from '../faces'
import type { CardInput, CardLayoutModel } from '../model'
import type { LoopTimeline } from '../tray/timeline'
import type { TrayRenderer } from '../tray/types'

export interface VideoFormat {
  mimeType: string
  ext: 'mp4' | 'webm'
  label: 'MP4' | 'WebM'
}

const PROBE_ORDER: ReadonlyArray<VideoFormat> = [
  { mimeType: 'video/mp4;codecs=avc1.640028', ext: 'mp4', label: 'MP4' },
  { mimeType: 'video/mp4;codecs=avc1.42E028', ext: 'mp4', label: 'MP4' },
  { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mimeType: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM' },
  { mimeType: 'video/webm', ext: 'webm', label: 'WebM' },
]

export function detectVideoFormat(): VideoFormat | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null
  for (const fmt of PROBE_ORDER) {
    try {
      if (MediaRecorder.isTypeSupported(fmt.mimeType)) return fmt
    } catch {
      // Ignore unsupported codec probe errors.
    }
  }
  return null
}

/**
 * Record an 8.00s real-time 1440 x 1080 loop video via captureStream(30) + MediaRecorder.
 * Stops cleanly with an explanatory error if the browser tab is hidden mid-recording.
 */
export async function exportCardVideo(
  input: CardInput,
  layout: CardLayoutModel,
  timeline: LoopTimeline,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  format: VideoFormat,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const copy = cardCopy(input, layout)
  await ensureCardFonts(
    `${copy.leftHeadline} ${copy.rightHeadline} ${layout.rows.map((r) => r.label).join(' ')}`
  )

  const scale = 1.2 // 1440 x 1080
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(CARD_W * scale)
  canvas.height = Math.round(CARD_H * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for video recording.')
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Video recording is not supported in this browser.')
  }

  // Paint frame 0 before starting capture so initial stream frame is the finished card.
  tray.setTheme(input.theme)
  tray.setFaces(faces)
  paintCard(ctx, input, timeline.at(0), tray, scale)

  const stream = canvas.captureStream(30)
  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: 4_000_000,
  })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data)
  }

  return await new Promise<Blob>((resolve, reject) => {
    let rafId = 0
    let finished = false
    const startMs = window.performance.now()

    const stopAll = () => {
      if (rafId) cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibility)
      signal.removeEventListener('abort', onAbort)
      for (const track of stream.getTracks()) track.stop()
    }

    const fail = (err: Error) => {
      if (finished) return
      finished = true
      stopAll()
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          // Ignore recorder stop error during abort.
        }
      }
      reject(err)
    }

    const onVisibility = () => {
      if (document.hidden) {
        fail(new Error('Keep this tab open while the video records.'))
      }
    }

    const onAbort = () => {
      fail(new DOMException('Video export cancelled', 'AbortError'))
    }

    if (signal.aborted) {
      onAbort()
      return
    }
    if (document.hidden) {
      onVisibility()
      return
    }

    document.addEventListener('visibilitychange', onVisibility)
    signal.addEventListener('abort', onAbort, { once: true })

    recorder.onerror = () => {
      fail(new Error('Video recording failed.'))
    }

    recorder.onstop = () => {
      if (finished) return
      finished = true
      stopAll()
      onProgress(1)
      resolve(new Blob(chunks, { type: format.mimeType.split(';')[0] || 'video/mp4' }))
    }

    const tick = (now: number) => {
      if (finished) return
      const elapsed = now - startMs
      const clamped = Math.min(LOOP_DURATION_MS, Math.max(0, elapsed))
      tray.setTheme(input.theme)
      tray.setFaces(faces)
      paintCard(ctx, input, timeline.at(clamped), tray, scale)
      onProgress(Math.min(0.99, clamped / LOOP_DURATION_MS))
      if (elapsed >= LOOP_DURATION_MS) {
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      rafId = requestAnimationFrame(tick)
    }

    recorder.start(250)
    rafId = requestAnimationFrame(tick)
  })
}
