import { paintBrandMark } from '../../whereItWent/card/paintMark'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { CARD_PALETTES } from '../../whereItWent/tones'
import { LANDSCAPE_STAGE } from '../column/geometry'
import { jarCopy } from '../copy'
import { paintColumnStage } from './paintColumn'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarInput } from '../model'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

function fitEllipsis(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  const ell = '...'
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(text.slice(0, mid) + ell).width <= maxW) lo = mid
    else hi = mid - 1
  }
  return lo > 0 ? text.slice(0, lo).trimEnd() + ell : ell
}

/**
 * Paint the 1200 x 900 (4:3) landscape Core Sample card at `scale` (2x -> 2400 x 1800 PNG).
 * Exact coordinates match Opus's Section 2.8 spec.
 */
export function paintJarLandscape(
  ctx: CanvasRenderingContext2D,
  input: JarInput,
  frame: ColumnFrame,
  renderer: ColumnRenderer,
  scale: number,
  opts?: {
    isExample?: boolean
    eurRegion?: 'EUR' | 'EUR_DE' | 'EUR_HR'
    plateImage?: HTMLImageElement | null
    customCoinBitmap?: HTMLCanvasElement | null
    highlightLayerIndex?: number | null
  }
): void {
  const pal = CARD_PALETTES[input.theme]
  const isDark = input.theme === 'dark'
  const hairline = isDark ? '#35322C' : '#D9D6CE'
  const isExample = opts?.isExample ?? false
  const eurRegion = opts?.eurRegion ?? 'EUR'

  // Live-synced headline and goods rows in step with the pour (zero amounts leaked when hidden)
  const displayTotal =
    input.display === 'amounts' && frame.displayTotalCents !== frame.layout.totalCents
      ? frame.displayTotalCents
      : frame.layout.totalCents
  const baseCopy = jarCopy(input, frame.layout, isExample, eurRegion)
  const headlineText =
    input.display === 'amounts' && !frame.layout.isEmpty
      ? formatMoneyWhole(displayTotal, input.currency)
      : baseCopy.headline

  const liveLayout =
    input.display === 'amounts' && displayTotal !== frame.layout.totalCents && !frame.layout.isEmpty
      ? { ...frame.layout, totalCents: displayTotal }
      : frame.layout
  const rowsCopy =
    liveLayout === frame.layout ? baseCopy : jarCopy(input, liveLayout, isExample, eurRegion)

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)

  // 1. Flat Patina ground (#100F0D or #F0EFEB)
  ctx.fillStyle = pal.ground
  ctx.fillRect(0, 0, LANDSCAPE_STAGE.w, LANDSCAPE_STAGE.h)

  // 2. Column, scale object, and aligned layer amounts on the left/center
  paintColumnStage(ctx, input, frame, baseCopy, LANDSCAPE_STAGE, renderer, scale, {
    plateImage: opts?.plateImage ?? null,
    customCoinBitmap: opts?.customCoinBitmap ?? null,
    highlightLayerIndex: opts?.highlightLayerIndex ?? null,
    drawAmounts: true,
    customInitial: input.customGood.name.trim() || 'I',
  })

  // 3. Right editorial ledger (x = 764..1140)
  const textX = 764
  const textMaxW = 1140 - textX

  let headSize = 96
  const minHeadSize = input.display === 'amounts' ? 24 : 36
  while (headSize > minHeadSize) {
    ctx.font = `600 ${headSize}px ${DISPLAY_FONT}`
    if (ctx.measureText(headlineText).width <= textMaxW) break
    headSize -= 2
  }
  ctx.font = `600 ${headSize}px ${DISPLAY_FONT}`
  ctx.fillStyle = pal.ink
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  // Never truncate a currency amount with an ellipsis; shrink font instead
  const finalHeadline =
    input.display === 'amounts' ? headlineText : fitEllipsis(ctx, headlineText, textMaxW)
  ctx.fillText(finalHeadline, textX, 356)

  // Subline at baseline 402
  ctx.font = `400 28px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.fillText(fitEllipsis(ctx, baseCopy.subline, textMaxW), textX, 402)

  // Goods / stats rows separated by hairlines at 452 and 578
  const rows = rowsCopy.cardRows.slice(0, 2)
  const rowSpecs = [
    { ruleY: 452, bigY: 512, subY: 546 },
    { ruleY: 578, bigY: 638, subY: 672 },
  ] as const

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    const spec = rowSpecs[i]!
    const rowAlpha = 1

    ctx.save()
    ctx.strokeStyle = hairline
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(textX, spec.ruleY + 0.5)
    ctx.lineTo(1140, spec.ruleY + 0.5)
    ctx.stroke()

    ctx.globalAlpha = rowAlpha
    let bigSz = 40
    while (bigSz > 26) {
      ctx.font = `600 ${bigSz}px ${DISPLAY_FONT}`
      if (ctx.measureText(row.landscapeBig).width <= textMaxW) break
      bigSz -= 2
    }
    ctx.font = `600 ${bigSz}px ${DISPLAY_FONT}`
    ctx.fillStyle = pal.ink
    ctx.fillText(fitEllipsis(ctx, row.landscapeBig, textMaxW), textX, spec.bigY)

    ctx.font = `400 23px ${UI_FONT}`
    ctx.fillStyle = pal.secondary
    ctx.fillText(fitEllipsis(ctx, row.landscapeSub, textMaxW), textX, spec.subY)
    ctx.restore()
  }

  // 4. Footer at baseline 858 (scale/example left, mark + tokencircles.com right)
  ctx.font = `400 22px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(baseCopy.footerLeft, 96, 858)

  ctx.textAlign = 'right'
  const urlW = ctx.measureText(baseCopy.footerRight).width
  const markSize = 24
  ctx.fillText(baseCopy.footerRight, 1140, 858)
  paintBrandMark(ctx, 1140 - urlW - markSize * 0.5 - 10, 858 - 7, markSize, input.theme)

  ctx.restore()
}
