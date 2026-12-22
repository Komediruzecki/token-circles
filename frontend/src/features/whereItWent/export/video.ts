import { recordLoopVideo } from '../../publicCards/export/recordVideo'
import { ensureCardFonts } from '../card/fonts'
import { CARD_SHAPES } from '../card/shape'
import { cardCopy, phoneCopy } from '../copy'
import { LOOP_DURATION_MS } from '../tray/timeline'
import type { CardShape } from '../card/shape'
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
 * Record an 8.00s real-time loop video (`1440x1080` landscape or `1080x1350` portrait) via
 * captureStream(30) + MediaRecorder.
 */
export async function exportCardVideo(
  input: CardInput,
  layout: CardLayoutModel,
  timeline: LoopTimeline,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  format: VideoFormat,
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

  return await recordLoopVideo(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.videoScale,
      durationMs: LOOP_DURATION_MS,
      paint: (ctx, ms, scale) => {
        tray.setTheme(input.theme)
        tray.setFaces(faces)
        spec.paint(ctx, input, timeline.at(ms), tray, scale)
      },
    },
    format,
    onProgress,
    signal
  )
}
