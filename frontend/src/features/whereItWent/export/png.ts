import { ensureCardFonts } from '../card/fonts'
import { CARD_SHAPES } from '../card/shape'
import { cardCopy, phoneCopy } from '../copy'
import { restingFrame } from '../run/timeline'
import type { CardShape } from '../card/shape'
import type { TokenFaceSpec } from '../faces'
import type { CardInput, CardLayoutModel } from '../model'
import type { TrayRenderer } from '../tray/types'

export const PNG_SCALE = 2 // 2400 x 1800 landscape

function fontSampleText(input: CardInput, layout: CardLayoutModel, shape: CardShape): string {
  const names = layout.rows.map((r) => r.label).join(' ')
  if (shape === 'portrait') {
    const pCopy = phoneCopy(input, layout, false)
    const cCopy = cardCopy(input, layout)
    return `${pCopy.claim} ${pCopy.sub} ${cCopy.footerLeft} ${cCopy.footerRight} ${names}`
  }
  const copy = cardCopy(input, layout)
  return `${copy.leftHeadline} ${copy.leftSub} ${copy.rightHeadline} ${copy.rightSub} ${copy.footerLeft} ${copy.footerRight} ${names}`
}

/** Render a finished static PNG Blob (`2400 x 1800` landscape or `1080 x 1350` portrait). */
export async function exportCardPng(
  input: CardInput,
  layout: CardLayoutModel,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  faceIndexOf: (id: string) => number,
  shape: CardShape = 'landscape',
  secondaryLayout: CardLayoutModel | null = null
): Promise<Blob> {
  const spec = CARD_SHAPES[shape]
  await ensureCardFonts(fontSampleText(input, layout, shape))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(spec.w * spec.pngScale)
  canvas.height = Math.round(spec.h * spec.pngScale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for PNG export.')

  const frame = restingFrame(
    layout,
    faceIndexOf,
    undefined,
    undefined,
    shape === 'landscape' ? secondaryLayout : null
  )
  tray.setTheme(input.theme)
  tray.setFaces(faces)
  spec.paint(ctx, input, frame, tray, spec.pngScale)

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode PNG.'))
    }, 'image/png')
  })
}
