import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { encodeLoopGif } from '../../publicCards/export/encodeGif'
import { ensureCardFonts } from '../card/fonts'
import { CARD_SHAPES } from '../card/shape'
import { cardCopy, phoneCopy } from '../copy'
import { RUN_LOOKS } from '../run/looks'
import { CARD_PALETTES, hexToRgbTuple } from '../tones'
import type { RgbColor } from 'gifenc'
import type { CardShape } from '../card/shape'
import type { TokenFaceSpec } from '../faces'
import type { CardInput, CardLayoutModel } from '../model'
import type { LoopTimeline } from '../run/timeline'
import type { TrayRenderer } from '../tray/types'

function toRgb(hex: string): RgbColor {
  const [r, g, b] = hexToRgbTuple(hex)
  return [r, g, b]
}

function pinnedColorsFor(input: CardInput): RgbColor[] {
  const pal = CARD_PALETTES[input.theme]
  const cardLook = CARD_LOOKS[input.theme]
  const runLook = RUN_LOOKS[input.theme]
  const unique = new Set<string>([
    cardLook.ground,
    cardLook.card,
    cardLook.lamp,
    cardLook.text,
    cardLook.secondary,
    cardLook.keptText,
    cardLook.short,
    cardLook.warm,
    runLook.shade,
    runLook.inkA,
    runLook.inkB,
    ...pal.metals,
    ...pal.inks,
  ])
  return [...unique].map(toRgb)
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

  const sampleTimes = timeline.mode === 'month-year' ? [0, 2900, 4200] : [0, 2700, 4400]

  return await encodeLoopGif(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.gifScale,
      fallbackScale: spec.gifFallbackScale,
      schedule: timeline.gifSchedule(),
      pinned: pinnedColorsFor(input),
      sampleTimes,
      paint: (ctx, ms, scale) => {
        tray.setTheme(input.theme)
        tray.setFaces(faces)
        spec.paint(ctx, input, timeline.at(ms), tray, scale)
      },
    },
    onProgress,
    signal
  )
}
