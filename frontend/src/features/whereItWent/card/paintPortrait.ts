import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { paintGround } from '../../publicCards/paintSurface'
import {
  cardCopy,
  formatMoneyWhole,
  formatPhoneKeptSub,
  formatTokenMoney,
  phoneCopy,
  shortGroupLabel,
} from '../copy'
import { buildRingProjection, projectWorldPoint } from '../run/pick'
import { CARD_PALETTES, METAL_KEPT, METAL_SHORT } from '../tones'
import { paintCoin } from '../tray/coin2d'
import { PORTRAIT, trayWindow } from './geometry'
import { paintBrandMark } from './paintMark'
import type { TokenFaceSpec } from '../faces'
import type { CardInput } from '../model'
import type { Metal } from '../tones'
import type { TrayFrame, TrayRenderer } from '../tray/types'
import type { Axis } from './geometry'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

interface KeyEntry {
  label: string
  value: string
  metal: Metal
  face?: TokenFaceSpec
  alpha: number
}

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

function fitGroupLabel(ctx: CanvasRenderingContext2D, label: string, maxWidth: number): string {
  if (ctx.measureText(label).width <= maxWidth) return label
  const short = shortGroupLabel(label)
  if (short !== label && ctx.measureText(short).width <= maxWidth) return short
  return fitTextEllipsis(ctx, short, maxWidth)
}

/**
 * Paint the 1080 x 1350 (4:5 feed-native) portrait Still Standing card onto `ctx` at `scale`.
 * All typography stays at 34..80px so every figure remains crisp inside a 390px phone feed.
 */
export function paintPortrait(
  ctx: CanvasRenderingContext2D,
  input: CardInput,
  frame: TrayFrame,
  tray: TrayRenderer,
  scale: number,
  opts?: { paintSurface?: boolean }
): void {
  const layout = frame.activeModel
  const look = CARD_LOOKS[input.theme]
  const pal = CARD_PALETTES[input.theme]
  const pCopy = phoneCopy(input, layout, false)
  const cCopy = cardCopy(input, layout)
  const isShares = input.display === 'shares'
  const lead = layout.lead
  const paintSurface = opts?.paintSurface ?? true

  let claimText = pCopy.claim
  let claimTone = pCopy.tone
  let subText = pCopy.sub
  const stepped = frame.run?.stepped
  if (stepped && !layout.isEmpty && layout.scale === 'income') {
    if (stepped.isShort) {
      claimText = pCopy.claim
      claimTone = 'short'
      subText = pCopy.sub
    } else {
      claimText = `${stepped.standingCount} still standing`
      claimTone = 'kept'
      if (!isShares) {
        subText = formatPhoneKeptSub(stepped.remainingMoney, layout.income, input, lead, false)
      }
    }
  }

  // Rows always display their true resting amounts and fade in when their group finishes falling
  const entries: KeyEntry[] = layout.rows
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => row.money[lead] > 0 || row.tokens > 0)
    .map(({ row, idx }) => ({
      label: row.label,
      value: isShares
        ? row.tokens === 0 && row.money[lead] > 0
          ? '<1%'
          : `${row.tokens}%`
        : formatMoneyWhole(row.money[lead], input.currency),
      metal: row.inTray === 0 && row.tokens > 0 ? METAL_SHORT : row.tone,
      face: row.face,
      alpha: frame.rowAlpha[idx] ?? 1,
    }))

  if (!layout.isEmpty && layout.scale === 'income') {
    const showShort = stepped ? stepped.isShort : layout.kept[lead] < 0
    if (showShort) {
      const over = layout.spentTokens - 100
      entries.push({
        label: 'Short',
        value: isShares
          ? over > 0
            ? `+${over}%`
            : '<1%'
          : formatMoneyWhole(Math.abs(layout.kept[lead]), input.currency),
        metal: METAL_SHORT,
        alpha: frame.claimAlpha,
      })
    } else {
      const keptTokensShown = stepped ? stepped.standingCount : layout.keptTokens
      const keptMoneyShown = stepped ? stepped.remainingMoney[lead] : layout.kept[lead]
      entries.push({
        label: 'Kept',
        value: isShares ? `${keptTokensShown}%` : formatMoneyWhole(keptMoneyShown, input.currency),
        metal: METAL_KEPT,
        alpha: frame.claimAlpha,
      })
    }
  }

  const rows = frame.keyRows ?? Math.ceil(entries.length / 2)
  const pitch = rows <= 3 ? 60 : rows === 4 ? 54 : 50
  const keyTop = 1236 - rows * pitch
  const top = input.period === 'both' ? 256 : 216
  const axis: Axis = 'none'
  const { w, h } = trayWindow(axis)
  const contentW = 960
  const left = (PORTRAIT.w - contentW) / 2
  const right = left + contentW

  const availH = Math.max(240, keyTop - 24 - top)
  const k = Math.min(contentW / w, availH / h)
  const stampW = w * k
  const stampH = h * k
  const stampX = (PORTRAIT.w - stampW) / 2
  const stampY = top + (availH - stampH) / 2

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)

  // 1. Card ground
  if (paintSurface) {
    paintGround(ctx, input.theme, PORTRAIT.w, PORTRAIT.h)
  } else {
    ctx.clearRect(0, 0, PORTRAIT.w, PORTRAIT.h)
  }

  // 2. Headline and subline
  const textAlpha = frame.textAlpha ?? 1
  let claimSize = 80
  while (claimSize > 60) {
    ctx.font = `600 ${claimSize}px ${DISPLAY_FONT}`
    if (ctx.measureText(claimText).width <= contentW) break
    claimSize -= 2
  }

  if (frame.claimAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.font = `600 ${claimSize}px ${DISPLAY_FONT}`
    ctx.fillStyle =
      claimTone === 'kept' ? pal.keptHeadline : claimTone === 'short' ? pal.shortHeadline : pal.ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(fitTextEllipsis(ctx, claimText, contentW), left, 122)
    ctx.restore()
  }

  if (subText && textAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha =
      textAlpha * (stepped && !isShares && layout.scale === 'income' ? frame.claimAlpha : 1)
    ctx.font = `400 36px ${UI_FONT}`
    ctx.fillStyle = pal.secondary
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    if (input.period === 'both' && subText.includes(', ')) {
      const splitIdx = subText.indexOf(', ')
      const line1 = subText.slice(0, splitIdx)
      const line2 = subText.slice(splitIdx + 2)
      ctx.fillText(fitTextEllipsis(ctx, line1, contentW), left, 172)
      ctx.fillText(fitTextEllipsis(ctx, line2, contentW), left, 216)
    } else {
      ctx.fillText(fitTextEllipsis(ctx, subText, contentW), left, 172)
    }
    ctx.restore()
  }

  // 3. Stamp Still Standing sculpture synchronously 1:1 in pixel space
  const traySource = tray.draw(frame, k * scale, axis)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(traySource, Math.round(stampX * scale), Math.round(stampY * scale))
  ctx.restore()

  // 3b. "+N" plain text at outer cuprite overflow arc end
  if (layout.overflowMore > 0 && frame.run?.moreAnchor && frame.claimAlpha > 0.02) {
    const cam = buildRingProjection(w / h, axis, true)
    const pt = projectWorldPoint(cam, frame.run.moreAnchor)
    const sx = stampX + pt.u * stampW
    const sy = stampY + pt.v * stampH
    const label = layout.overflowMore > 99 ? '99+' : `+${layout.overflowMore}`
    ctx.save()
    ctx.globalAlpha = frame.claimAlpha
    ctx.fillStyle = pal.shortHeadline
    ctx.font = `600 28px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, sx, sy)
    ctx.restore()
  }

  // 4. Two-column hairline key below sculpture
  if (entries.length > 0) {
    const colGap = 48
    const colW = (contentW - colGap) / 2
    const keyFont = rows >= 5 ? 34 : 36
    const coinR = rows >= 5 ? 16 : 18
    const coinGap = 16
    const hairline = look.rule

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx]!
      if (entry.alpha <= 0.01) continue
      const col = idx < rows ? 0 : 1
      const r = idx < rows ? idx : idx - rows
      const colX = left + col * (colW + colGap)
      const rowMidY = keyTop + (r + 0.5) * pitch

      ctx.save()
      ctx.globalAlpha = entry.alpha

      paintCoin(ctx, colX + coinR, rowMidY, coinR, entry.metal, input.theme, entry.face)

      ctx.font = `500 ${keyFont}px ${UI_FONT}`
      const valW = ctx.measureText(entry.value).width
      ctx.fillStyle = entry.metal === METAL_KEPT ? pal.keptHeadline : pal.ink
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      ctx.fillText(entry.value, colX + colW, rowMidY)

      ctx.font = `400 ${keyFont}px ${UI_FONT}`
      ctx.fillStyle = pal.ink
      ctx.textAlign = 'left'
      const labelMaxW = Math.max(60, colW - coinR * 2 - coinGap - valW - 14)
      ctx.fillText(fitGroupLabel(ctx, entry.label, labelMaxW), colX + coinR * 2 + coinGap, rowMidY)

      const colCount = col === 0 ? rows : entries.length - rows
      if (r < colCount - 1) {
        const lineY = Math.round(keyTop + (r + 1) * pitch) + 0.5
        ctx.strokeStyle = hairline
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(colX, lineY)
        ctx.lineTo(colX + colW, lineY)
        ctx.stroke()
      }

      ctx.restore()
    }
  }

  // 5. Footer at baseline 1292
  ctx.font = `400 36px ${UI_FONT}`
  ctx.fillStyle = pal.secondary
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'right'
  const urlW = ctx.measureText(cCopy.footerRight).width
  const markSize = 36
  const rightBlockW = urlW + markSize + 18
  ctx.fillText(cCopy.footerRight, right, 1292)
  paintBrandMark(ctx, right - urlW - markSize * 0.5 - 12, 1292 - 11, markSize, input.theme)

  if (textAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = textAlpha
    ctx.textAlign = 'left'
    const leftMaxW = Math.max(120, contentW - rightBlockW - 24)
    let footerLeft = cCopy.footerLeft
    if (ctx.measureText(footerLeft).width > leftMaxW && !isShares && !layout.isEmpty) {
      footerLeft = `1 token = ${formatTokenMoney(layout.tokenCents[lead], input.currency)}`
    }
    ctx.fillText(fitTextEllipsis(ctx, footerLeft, leftMaxW), left, 1292)
    ctx.restore()
  }

  ctx.restore()
}
