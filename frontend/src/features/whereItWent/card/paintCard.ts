import { cardCopy, rowRightStrings } from '../copy'
import { drawTokenFace } from '../faces'
import { CARD_PALETTES } from '../tones'
import {
  baseListMetrics,
  CARD_H,
  CARD_MARGIN,
  CARD_W,
  cellCenter,
  FOOTER_Y,
  HEADLINE_Y,
  LIST_RIGHT,
  LIST_X_NORMAL,
  LIST_X_OVERFLOW,
  STAMP_X,
  STAMP_Y,
  SUBLINE_Y,
  TOKEN_RADIUS,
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
 * Paint the complete 1200 x 900 logical-unit card onto `ctx` at `scale` (e.g. `scale = 2` for
 * 2400 x 1800 PNG export, `scale = 0.8` for 960 x 720 GIF, or DPR-scaled for live preview).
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

  // 1. Flat ground (never glows, never gradients)
  ctx.fillStyle = pal.ground
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // 2. Stamp Three.js or 2D fallback tray synchronously 1:1 in pixel space (zero bilinear softening)
  const traySource = tray.draw(frame, scale)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(traySource, Math.round(STAMP_X * scale), Math.round(STAMP_Y * scale))
  ctx.restore()

  // 2b. "+N" copper overflow badge in top slot of column 10 when spentTokens > 110
  if (layout.overflowMore > 0 && frame.claimAlpha > 0.02) {
    const badgePt = cellCenter(10, 0)
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.beginPath()
    ctx.arc(badgePt.x, badgePt.y, TOKEN_RADIUS, 0, Math.PI * 2)
    ctx.fillStyle = pal.short
    ctx.fill()
    ctx.fillStyle = pal.icon
    ctx.font = `600 18px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(`+${layout.overflowMore}`, badgePt.x, badgePt.y + 1)
    ctx.restore()
  }

  // 3. Headline pair (both shrink together from 52 down to 44 until title + claim + 96 <= 1080)
  const contentWidth = CARD_W - CARD_MARGIN * 2 // 1080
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

  // Sublines directly beneath headlines (24 units)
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

  // 4. Right-hand breakdown list (auto-scaled uniformly to prevent long-currency overflow)
  const hasOverflow = layout.overflow.length > 0 || layout.overflowMore > 0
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

    // Step whole list down together until widest row fits (including secondary yearly string), floor 26 then ellipsis.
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

      ctx.save()
      ctx.globalAlpha = alpha

      // Flat miniature token chip in the row's exact tone + same icon
      const chipCx = listX + chipSize / 2
      ctx.beginPath()
      ctx.arc(chipCx, rowMidY, chipSize / 2, 0, Math.PI * 2)
      ctx.fillStyle = pal.tones[row.tone]
      ctx.fill()
      drawTokenFace(ctx, row.face, chipCx, rowMidY, chipSize * 0.56, pal.icon)

      // Measure right-side amounts first so long names truncate cleanly without ever hitting figures
      ctx.font = `500 ${nameSize}px ${UI_FONT}`
      const primaryW = ctx.measureText(right.primary).width
      let secondaryW = 0
      if (right.secondary) {
        ctx.font = `400 ${yearSize}px ${UI_FONT}`
        secondaryW = ctx.measureText(right.secondary).width
      }
      const rightColW = Math.max(primaryW, secondaryW)

      // Group name (left aligned beside chip)
      ctx.font = `400 ${nameSize}px ${UI_FONT}`
      ctx.fillStyle = pal.ink
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const nameX = listX + chipSize + chipGap
      const nameMaxW = Math.max(80, listW - chipSize - chipGap - rightColW - 16)
      ctx.fillText(fitTextEllipsis(ctx, row.label, nameMaxW), nameX, rowMidY)

      // Right-aligned monthly/primary amount + secondary yearly line underneath with generous vertical air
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

  // 5. Footer: scale legend bottom-left, brand mark + tokencircles.com bottom-right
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
