import { paintBrandMark } from '../../whereItWent/card/paintMark'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { CARD_PALETTES } from '../../whereItWent/tones'
import { PORTRAIT_STAGE } from '../column/geometry'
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
 * Paint the 1080 x 1350 (4:5 feed-native) portrait Core Sample card matching Mockup 4.
 * Exact coordinates follow Opus's Section 2.8 spec (headline 80..56px at y=132, subline 34px at
 * y=184, column 324px wide from rim 230 to foot 1062, goods rows at 1152 & 1228, footer at 1306).
 */
export function paintJarPortrait(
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
  }
): void {
  const pal = CARD_PALETTES[input.theme]
  const isDark = input.theme === 'dark'
  const hairline = isDark ? '#35322C' : '#D9D6CE'
  const isExample = opts?.isExample ?? false
  const eurRegion = opts?.eurRegion ?? 'EUR'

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

  const left = 64
  const right = 1016
  const contentW = right - left

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)

  // 1. Flat Patina ground
  ctx.fillStyle = pal.ground
  ctx.fillRect(0, 0, PORTRAIT_STAGE.w, PORTRAIT_STAGE.h)

  // 2. Headline (x = 64, baseline 132, Jost 600, 80 down to 56)
  let headSize = 80
  while (headSize > 56) {
    ctx.font = `600 ${headSize}px ${DISPLAY_FONT}`
    if (ctx.measureText(headlineText).width <= contentW) break
    headSize -= 2
  }
  ctx.font = `600 ${headSize}px ${DISPLAY_FONT}`
  ctx.fillStyle = pal.ink
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(fitEllipsis(ctx, headlineText, contentW), left, 132)

  // Subline (baseline 184, 34px) with crisp short rule prefix matching Mockup 4
  ctx.strokeStyle = hairline
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(left, 173)
  ctx.lineTo(left + 44, 173)
  ctx.stroke()

  ctx.font = `400 34px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.fillText(fitEllipsis(ctx, baseCopy.subline, contentW - 60), left + 60, 184)

  // 3. Column, scale object, and aligned right-edge layer amounts
  paintColumnStage(ctx, input, frame, baseCopy, PORTRAIT_STAGE, renderer, scale, {
    plateImage: opts?.plateImage ?? null,
    customCoinBitmap: opts?.customCoinBitmap ?? null,
    drawAmounts: true,
    customInitial: input.customGood.name.trim() || 'I',
  })

  // 4. Goods / stats hairline rows at baselines 1152 and 1228 (hairline at 1178)
  const rows = rowsCopy.cardRows.slice(0, 2)
  const baselines = [1152, 1228] as const

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    const by = baselines[i]!
    const rowAlpha = 1

    if (i === 1) {
      ctx.strokeStyle = hairline
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(left, 1178.5)
      ctx.lineTo(right, 1178.5)
      ctx.stroke()
    }

    ctx.save()
    ctx.globalAlpha = rowAlpha
    ctx.textBaseline = 'alphabetic'
    ctx.font = `500 36px ${UI_FONT}`
    const rightW = ctx.measureText(row.right).width
    ctx.fillStyle = pal.ink
    ctx.textAlign = 'right'
    ctx.fillText(row.right, right, by)

    ctx.font = `400 36px ${UI_FONT}`
    ctx.fillStyle = pal.secondary
    ctx.textAlign = 'left'
    const leftMaxW = Math.max(120, contentW - rightW - 28)
    ctx.fillText(fitEllipsis(ctx, row.left, leftMaxW), left, by)
    ctx.restore()
  }

  // 5. Footer at baseline 1306
  ctx.font = `400 34px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillText(baseCopy.footerLeft, left, 1306)

  ctx.textAlign = 'right'
  const urlW = ctx.measureText(baseCopy.footerRight).width
  const markSize = 34
  ctx.fillText(baseCopy.footerRight, right, 1306)
  paintBrandMark(ctx, right - urlW - markSize * 0.5 - 12, 1306 - 10, markSize, input.theme)

  ctx.restore()
}
