import type { VideoFormat } from '../../whereItWent/export/video'

export interface VideoCard {
  width: number
  height: number
  scale: number
  durationMs: number
  paint(ctx: CanvasRenderingContext2D, ms: number, scale: number): void
}

/**
 * Record a real-time loop video (`captureStream(30)` + `MediaRecorder`) from any `VideoCard`.
 */
export async function recordLoopVideo(
  card: VideoCard,
  format: VideoFormat,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(card.width * card.scale)
  canvas.height = Math.round(card.height * card.scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for video recording.')
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Video recording is not supported in this browser.')
  }

  card.paint(ctx, 0, card.scale)

  const stream = canvas.captureStream(30)
  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: 8_000_000,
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
      const clamped = Math.min(card.durationMs, Math.max(0, elapsed))
      card.paint(ctx, clamped, card.scale)
      onProgress(Math.min(0.99, clamped / card.durationMs))
      if (elapsed >= card.durationMs) {
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      rafId = requestAnimationFrame(tick)
    }

    recorder.start(250)
    rafId = requestAnimationFrame(tick)
  })
}
