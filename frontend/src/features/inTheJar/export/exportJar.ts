import { encodeLoopGif } from '../../publicCards/export/encodeGif'
import { recordLoopVideo } from '../../publicCards/export/recordVideo'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { CARD_PALETTES, hexToRgbTuple } from '../../whereItWent/tones'
import { JAR_SHAPES } from '../card/shape'
import { loadPileAtlas } from '../column/pourData'
import { buildColumnScene, poseScene } from '../column/scene'
import { JAR_LOOP_DURATION_MS, jarGifSchedule } from '../column/timeline'
import { jarCopy } from '../copy'
import { resolveGoodPriceCents } from '../goods'
import { layoutJar } from '../layout'
import { loadCustomScaleCoin } from '../scale/customCoinLoader'
import { loadScalePlate } from '../scale/scaleObjects'
import type { RgbColor } from 'gifenc'
import type { CardShape } from '../../whereItWent/card/shape'
import type { VideoFormat } from '../../whereItWent/export/video'
import type { ColumnRenderer } from '../column/types'
import type { JarInput } from '../model'

function toRgb(hex: string): RgbColor {
  const [r, g, b] = hexToRgbTuple(hex)
  return [r, g, b]
}

function pinnedColorsFor(input: JarInput): RgbColor[] {
  const pal = CARD_PALETTES[input.theme]
  const unique = new Set<string>([
    pal.ground,
    pal.ink,
    pal.secondary,
    pal.metals[0], // Copper
    pal.metals[1], // Brass
    pal.metals[3], // Bronze
    pal.metals[9], // Verdigris
    '#EADFC7',
    '#F3EAD6',
    '#2E5A4D',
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

  const isCustom = copy.scaleObject === 'custom'
  const [, plateImage, customCoinBitmap, atlas] = await Promise.all([
    ensureCardFonts(sample),
    copy.scaleObject && !isCustom
      ? loadScalePlate(copy.scaleObject, input.theme, 5000)
      : Promise.resolve(null),
    isCustom
      ? loadCustomScaleCoin(input.customGood.name.trim() || 'I', input.theme)
      : Promise.resolve(null),
    loadPileAtlas(),
  ])
  if (!layout.isEmpty && !atlas) {
    throw new Error('Could not load jar pieces. Check your connection and try again.')
  }
  const goodPricesCents = input.goods.map((g) => resolveGoodPriceCents(g, input, eurRegion))
  const scene = buildColumnScene(layout, input.theme, { atlas, goodPricesCents })
  return { spec, layout, copy, scene, plateImage, customCoinBitmap }
}

/** Export a finished Core Sample PNG (2400 x 1800 landscape or 1080 x 1350 portrait). */
export async function exportJarPng(
  input: JarInput,
  renderer: ColumnRenderer,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR'
): Promise<Blob> {
  const { spec, scene, plateImage, customCoinBitmap } = await prepareExportAssets(
    input,
    shape,
    isExample,
    eurRegion
  )
  await renderer.waitReady?.()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(spec.w * spec.pngScale)
  canvas.height = Math.round(spec.h * spec.pngScale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for PNG export.')

  const frame = poseScene(scene, 0)
  spec.paint(ctx, input, frame, renderer, spec.pngScale, {
    isExample,
    eurRegion,
    plateImage,
    customCoinBitmap,
  })

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode PNG.'))
    }, 'image/png')
  })
}

/** Export an 8.00 s looping Core Sample GIF via the shared `gifWriter` worker. */
export async function exportJarGif(
  input: JarInput,
  renderer: ColumnRenderer,
  shape: CardShape,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR',
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const { spec, scene, plateImage, customCoinBitmap } = await prepareExportAssets(
    input,
    shape,
    isExample,
    eurRegion
  )
  await renderer.waitReady?.()
  return await encodeLoopGif(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.gifScale,
      fallbackScale: spec.gifFallbackScale,
      schedule: jarGifSchedule(),
      pinned: pinnedColorsFor(input),
      sampleTimes: [0, 3200, 5200],
      paint: (ctx, ms, scale) => {
        const frame = poseScene(scene, ms)
        spec.paint(ctx, input, frame, renderer, scale, {
          isExample,
          eurRegion,
          plateImage,
          customCoinBitmap,
        })
      },
    },
    onProgress,
    signal
  )
}

/** Record an 8.00 s real-time Core Sample loop video (MP4 or WebM). */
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
  const { spec, scene, plateImage, customCoinBitmap } = await prepareExportAssets(
    input,
    shape,
    isExample,
    eurRegion
  )
  await renderer.waitReady?.()
  return await recordLoopVideo(
    {
      width: spec.w,
      height: spec.h,
      scale: spec.videoScale,
      durationMs: JAR_LOOP_DURATION_MS,
      paint: (ctx, ms, scale) => {
        const frame = poseScene(scene, ms)
        spec.paint(ctx, input, frame, renderer, scale, {
          isExample,
          eurRegion,
          plateImage,
          customCoinBitmap,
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
