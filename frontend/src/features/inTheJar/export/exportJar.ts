import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { encodeLoopGif } from '../../publicCards/export/encodeGif'
import { recordLoopVideo } from '../../publicCards/export/recordVideo'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { hexToRgbTuple } from '../../whereItWent/tones'
import { JAR_SHAPES } from '../card/shape'
import { GLASS_LOOKS } from '../column/looks'
import { poseAt } from '../column/pour'
import { JAR_LOOP_DURATION_MS, jarGifSchedule } from '../column/timeline'
import { jarCopy } from '../copy'
import { layoutJar } from '../layout'
import { loadGoodImage } from '../scale/goodsImages'
import type { RgbColor } from 'gifenc'
import type { CardShape } from '../../whereItWent/card/shape'
import type { VideoFormat } from '../../whereItWent/export/video'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarInput } from '../model'

function toRgb(hex: string): RgbColor {
  const [r, g, b] = hexToRgbTuple(hex)
  return [r, g, b]
}

function pinnedColorsFor(input: JarInput): RgbColor[] {
  const cardLook = CARD_LOOKS[input.theme]
  const glass = GLASS_LOOKS[input.theme]
  const unique = new Set<string>([
    cardLook.card,
    cardLook.ground,
    cardLook.text,
    cardLook.secondary,
    glass.warm,
    glass.young,
    glass.old,
    glass.lamp,
  ])
  return [...unique].map(toRgb)
}

async function prepareExportAssets(
  input: JarInput,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR'
) {
  const spec = JAR_SHAPES[shape]
  const layout = layoutJar(input, spec.columnHeight)
  const copy = jarCopy(input, layout, isExample, eurRegion)
  const sample = [
    copy.headline,
    copy.subline,
    copy.footerLeft,
    copy.footerRight,
    ...copy.layers.map((l) => `${l.label} ${l.value}`),
    ...copy.cardRows.map((r) => `${r.left} ${r.right} ${r.landscapeBig}`),
  ].join(' ')

  const [, goodImage] = await Promise.all([
    ensureCardFonts(sample),
    copy.scaleObject && copy.scaleObject !== 'custom'
      ? loadGoodImage(copy.scaleObject, input.theme, 5000)
      : Promise.resolve(null),
  ])
  return { spec, layout, copy, goodImage }
}

function makeFrame(input: JarInput, layout: ReturnType<typeof layoutJar>, ms: number): ColumnFrame {
  return {
    look: input.theme,
    plan: layout.plan,
    pose: poseAt(layout.plan, ms),
    layout,
  }
}

/** Export a finished In the Jar PNG (2400 x 1800 landscape or 1080 x 1350 portrait). */
export async function exportJarPng(
  input: JarInput,
  renderer: ColumnRenderer,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR'
): Promise<Blob> {
  const { spec, layout, goodImage } = await prepareExportAssets(input, shape, isExample, eurRegion)
  await renderer.waitReady?.()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(spec.w * spec.pngScale)
  canvas.height = Math.round(spec.h * spec.pngScale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for PNG export.')

  const frame = makeFrame(input, layout, 0)
  spec.paint(ctx, input, frame, renderer, spec.pngScale, {
    isExample,
    eurRegion,
    goodImage,
    paintSurface: true,
  })

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode PNG.'))
    }, 'image/png')
  })
}

/** Export an 8.00 s looping In the Jar GIF via the shared `gifWriter` worker (93 frames, no dithering). */
export async function exportJarGif(
  input: JarInput,
  renderer: ColumnRenderer,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR',
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const { spec, layout, goodImage } = await prepareExportAssets(input, shape, isExample, eurRegion)
  await renderer.waitReady?.()
  return await encodeLoopGif(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.gifScale,
      fallbackScale: spec.gifFallbackScale,
      schedule: jarGifSchedule(),
      pinned: pinnedColorsFor(input),
      sampleTimes: [0, 2900, 4300, 5500],
      paint: (ctx, ms, scale) => {
        const frame = makeFrame(input, layout, ms)
        spec.paint(ctx, input, frame, renderer, scale, {
          isExample,
          eurRegion,
          goodImage,
          paintSurface: true,
        })
      },
    },
    onProgress,
    signal
  )
}

/** Record an 8.00 s real-time In the Jar loop video (MP4 or WebM, 8 Mbps). */
export async function exportJarVideo(
  input: JarInput,
  renderer: ColumnRenderer,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR',
  format: VideoFormat,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const { spec, layout, goodImage } = await prepareExportAssets(input, shape, isExample, eurRegion)
  await renderer.waitReady?.()
  return await recordLoopVideo(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.videoScale,
      durationMs: JAR_LOOP_DURATION_MS,
      paint: (ctx, ms, scale) => {
        const frame = makeFrame(input, layout, ms)
        spec.paint(ctx, input, frame, renderer, scale, {
          isExample,
          eurRegion,
          goodImage,
          paintSurface: true,
        })
      },
    },
    format,
    onProgress,
    signal
  )
}

export async function copyJarComment(comment: string): Promise<boolean> {
  if (typeof window !== 'undefined' && window.navigator.clipboard?.writeText) {
    try {
      await window.navigator.clipboard.writeText(comment)
      return true
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = comment
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- legacy fallback when Clipboard API is unavailable on HTTP LAN / iOS Safari.
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
