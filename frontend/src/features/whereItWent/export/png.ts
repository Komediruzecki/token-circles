import { ensureCardFonts } from '../card/fonts'
import { CARD_H, CARD_W } from '../card/geometry'
import { paintCard } from '../card/paintCard'
import { cardCopy } from '../copy'
import { restingFrame } from '../tray/timeline'
import type { TokenFaceSpec } from '../faces'
import type { CardInput, CardLayoutModel } from '../model'
import type { TrayRenderer } from '../tray/types'

export const PNG_SCALE = 2 // 2400 x 1800

function fontSampleText(input: CardInput, layout: CardLayoutModel): string {
  const copy = cardCopy(input, layout)
  const names = layout.rows.map((r) => r.label).join(' ')
  return `${copy.leftHeadline} ${copy.leftSub} ${copy.rightHeadline} ${copy.rightSub} ${copy.footerLeft} ${copy.footerRight} ${names}`
}

/** Render a 2400 x 1800 static PNG Blob of the finished card. */
export async function exportCardPng(
  input: CardInput,
  layout: CardLayoutModel,
  tray: TrayRenderer,
  faces: readonly TokenFaceSpec[],
  faceIndexOf: (id: string) => number
): Promise<Blob> {
  await ensureCardFonts(fontSampleText(input, layout))
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W * PNG_SCALE
  canvas.height = CARD_H * PNG_SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not open canvas for PNG export.')

  const frame = restingFrame(layout, faceIndexOf)
  tray.setTheme(input.theme)
  tray.setFaces(faces)
  paintCard(ctx, input, frame, tray, PNG_SCALE)

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode PNG.'))
    }, 'image/png')
  })
}
