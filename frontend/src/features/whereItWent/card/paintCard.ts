import { cardCopy, rowRightStrings } from '../copy'
import { CARD_PALETTES, METAL_SHORT } from '../tones'
import { paintCoin } from '../tray/coin2d'
import {
  baseListMetrics,
  CARD_H,
  CARD_MARGIN,
  CARD_W,
  FOOTER_Y,
  HEADLINE_Y,
  LANDSCAPE,
  landscapeCellCenter,
  LIST_RIGHT,
  LIST_X_NORMAL,
  LIST_X_OVERFLOW,
  SUBLINE_Y,
  TRAY_SIZE,
  TRAY_Y,
} from './geometry'
import { paintBrandMark } from './paintMark'
import type { CardInput } from '../model'
import type { TrayFrame, TrayRenderer } from '../tray/types'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

function fitTextEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  const ell = '...'
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(text.slice(0, mid) + ell).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return lo > 0 ? text.slice(0, lo).trimEnd() + ell : ell
}

/**
 * Paint the complete 1200 x 900 logical-unit landscape card onto `ctx` at `scale`
 * (e.g. `scale = 2` for 2400 x 1800 PNG export, `scale = 0.8` for 960 x 720 GIF).
 */
export function paintCard(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  frame: TrayFrame,
  tray: TrayRenderer,
  scale: number
): void {
  const layout = frame.activeModel
  const pal = CARD_PALETTES[input.theme]
  const copy = cardCopy(input, layout)

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)

  // 1. Flat ground
  ctx.fillStyle = pal.ground
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // 2. Stamp tray synchronously 1:1 in pixel space (always column axis on landscape)
  const traySource = tray.draw(frame, LANDSCAPE.k * scale, 'column')
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(traySource, Math.round(LANDSCAPE.x * scale), Math.round(LANDSCAPE.y * scale))
  ctx.restore()

  // 2b. "+N" plain text in the tenth overflow slot when spentTokens > 110 (cap 99+)
  if (layout.overflowMore > 0 && frame.claimAlpha > 0.02) {
    const slotPt = landscapeCellCenter(10, 0)
    const label = layout.overflowMore > 99 ? '99+' : `+${layout.overflowMore}`
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.fillStyle = pal.shortHeadline
    ctx.font = `600 18px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, slotPt.x, slotPt.y + 1)
    ctx.restore()
  }

  // 3. Headline pair (both shrink together from 52 down to 44 until title + claim + 96 <= 1080)
  const contentWidth = CARD_W - CARD_MARGIN * 2
  const textAlpha = frame.textAlpha ?? 1
  let headlineSize = 52
  while (headlineSize > 44) {
    ctx.font = `600 ${headlineSize}px ${DISPLAY_FONT}`
    const leftW = ctx.measureText(copy.leftHeadline).width
    const rightW = copy.rightHeadline ? ctx.measureText(copy.rightHeadline).width : 0
    const gap = copy.rightHeadline ? 96 : 0
    if (leftW + rightW + gap <= contentWidth) break
    headlineSize -= 2
  }

  ctx.font = `600 ${headlineSize}px ${DISPLAY_FONT}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const leftMaxW = copy.rightHeadline
    ? contentWidth - ctx.measureText(copy.rightHeadline).width - 96
    : contentWidth
  if (textAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = textAlpha
    ctx.fillStyle = pal.ink
    ctx.fillText(
      fitTextEllipsis(ctx, copy.leftHeadline, Math.max(240, leftMaxW)),
      CARD_MARGIN,
      HEADLINE_Y
    )
    ctx.restore()
  }

  if (copy.rightHeadline && frame.claimAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.textAlign = 'right'
    ctx.fillStyle =
      copy.rightTone === 'kept'
        ? pal.keptHeadline
        : copy.rightTone === 'short'
          ? pal.shortHeadline
          : pal.ink
    ctx.fillText(copy.rightHeadline, LIST_RIGHT, HEADLINE_Y)
    ctx.restore()
  }

  // Sublines directly beneath headlines
  ctx.font = `400 24px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  if (copy.leftSub && textAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = textAlpha
    ctx.textAlign = 'left'
    ctx.fillText(copy.leftSub, CARD_MARGIN, SUBLINE_Y)
    ctx.restore()
  }
  if (copy.rightSub && frame.claimAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.textAlign = 'right'
    ctx.fillText(copy.rightSub, LIST_RIGHT, SUBLINE_Y)
    ctx.restore()
  }

  // 4. Right-hand breakdown list
  const hasOverflow = frame.rail ?? (layout.overflow.length > 0 || layout.overflowMore > 0)
  const listX = hasOverflow ? LIST_X_OVERFLOW : LIST_X_NORMAL
  const listW = LIST_RIGHT - listX
  const rows = layout.rows

  if (rows.length > 0) {
    const base = baseListMetrics(rows.length, hasOverflow)
    const rowStrings = rows.map((row) => rowRightStrings(row, input, layout))

    let nameSize = base.nameSize
    let yearSize = base.yearSize
    const chipSize = base.chipSize
    const chipGap = 18
    const midGap = 20

    while (nameSize > 26) {
      let fitsAll = true
      for (let i = 0; i < rows.length; i++) {
        ctx.font = `400 ${nameSize}px ${UI_FONT}`
        const nameW = ctx.measureText(rows[i]!.label).width
        ctx.font = `500 ${nameSize}px ${UI_FONT}`
        const primaryW = ctx.measureText(rowStrings[i]!.primary).width
        let secondaryW = 0
        if (rowStrings[i]!.secondary) {
          ctx.font = `400 ${yearSize}px ${UI_FONT}`
          secondaryW = ctx.measureText(rowStrings[i]!.secondary!).width
        }
        const rightColW = Math.max(primaryW, secondaryW)
        if (chipSize + chipGap + nameW + midGap + rightColW > listW) {
          fitsAll = false
          break
        }
      }
      if (fitsAll) break
      nameSize -= 2
      yearSize = Math.max(18, Math.round(nameSize * 0.64))
    }

    const totalH = base.rowPitch * rows.length
    const startY = TRAY_Y + (TRAY_SIZE - totalH) / 2

    for (let i = 0; i < rows.length; i++) {
      const alpha = frame.rowAlpha[i] ?? 1
      if (alpha <= 0.01) continue

      const row = rows[i]!
      const right = rowStrings[i]!
      const rowMidY = startY + base.rowPitch * (i + 0.5)
      const metal = row.inTray === 0 && row.tokens > 0 ? METAL_SHORT : row.tone

      ctx.save()
      ctx.globalAlpha = alpha

      // Miniature struck metal coin matching the tray alloy + icon
      const chipCx = listX + chipSize / 2
      paintCoin(ctx, chipCx, rowMidY, chipSize / 2, metal, input.theme, row.face)

      ctx.font = `500 ${nameSize}px ${UI_FONT}`
      const primaryW = ctx.measureText(right.primary).width
      let secondaryW = 0
      if (right.secondary) {
        ctx.font = `400 ${yearSize}px ${UI_FONT}`
        secondaryW = ctx.measureText(right.secondary).width
      }
      const rightColW = Math.max(primaryW, secondaryW)

      ctx.font = `400 ${nameSize}px ${UI_FONT}`
      ctx.fillStyle = pal.ink
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const nameX = listX + chipSize + chipGap
      const nameMaxW = Math.max(80, listW - chipSize - chipGap - rightColW - 16)
      ctx.fillText(fitTextEllipsis(ctx, row.label, nameMaxW), nameX, rowMidY)

      ctx.textAlign = 'right'
      if (right.secondary) {
        const primaryOffset = Math.round(nameSize * 0.36)
        const secondaryOffset = Math.round(yearSize * 0.88)
        ctx.font = `500 ${nameSize}px ${UI_FONT}`
        ctx.fillStyle = pal.ink
        ctx.fillText(right.primary, LIST_RIGHT, rowMidY - primaryOffset)

        ctx.font = `400 ${yearSize}px ${UI_FONT}`
        ctx.fillStyle = pal.secondary
        ctx.fillText(right.secondary, LIST_RIGHT, rowMidY + secondaryOffset)
      } else {
        ctx.font = `500 ${nameSize}px ${UI_FONT}`
        ctx.fillStyle = pal.ink
        ctx.fillText(right.primary, LIST_RIGHT, rowMidY)
      }

      ctx.restore()
    }
  }

  // 5. Footer: scale legend bottom-left, Patina mark + tokencircles.com bottom-right
  ctx.font = `400 24px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.textBaseline = 'alphabetic'
  if (textAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = textAlpha
    ctx.textAlign = 'left'
    ctx.fillText(copy.footerLeft, CARD_MARGIN, FOOTER_Y)
    ctx.restore()
  }

  ctx.textAlign = 'right'
  const urlWidth = ctx.measureText(copy.footerRight).width
  ctx.fillText(copy.footerRight, LIST_RIGHT, FOOTER_Y)
  paintBrandMark(ctx, LIST_RIGHT - urlWidth - 22, FOOTER_Y - 8, 30, input.theme)

  ctx.restore()
}
