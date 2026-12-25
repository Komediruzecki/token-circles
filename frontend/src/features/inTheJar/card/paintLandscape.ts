import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { fitText, paintGround, paintLogoMark } from '../../publicCards/paintSurface'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { LANDSCAPE_STAGE } from '../column/geometry'
import { jarCopy } from '../copy'
import { paintColumnStage, paintFloorGood } from './paintColumn'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarCopy } from '../copy'
import type { JarInput } from '../model'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

function paintSteppedHeadline(
  ctx: CanvasRenderingContext2D,
  input: JarInput,
  frame: ColumnFrame,
  copy: JarCopy,
  x: number,
  y: number,
  maxSz: number,
  minSz: number,
  room: number,
  subSz: number,
  subDy: number
): void {
  const look = CARD_LOOKS[frame.look]
  const pose = frame.pose
  const useSteppedMoney = input.display === 'amounts' && !frame.layout.isEmpty && !frame.plan.goal

  // Measure font size against the final resting headline so size never jumps mid-pour
  const size = fitText(ctx, copy.headline, 600, DISPLAY_FONT, maxSz, minSz, room)

  const drawHead = (text: string, alpha: number) => {
    if (alpha < 0.01) return
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = look.text
    ctx.font = `600 ${size}px ${DISPLAY_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(text, x - size * 0.035, y)
    ctx.restore()
  }

  if (pose.kept < 0) {
    drawHead(copy.headline, pose.head)
  } else if (useSteppedMoney) {
    if (pose.prevRunningCents !== null) {
      drawHead(formatMoneyWhole(pose.prevRunningCents, input.currency), pose.step[0])
    }
    drawHead(formatMoneyWhole(pose.runningCents, input.currency), pose.step[1])
  } else {
    drawHead(copy.headline, pose.kept === 0 ? pose.step[1] : 1)
  }

  const subAlpha = pose.kept < 0 ? pose.head : pose.kept === 0 ? pose.step[1] : 1
  if (subAlpha >= 0.01) {
    ctx.save()
    ctx.globalAlpha = subAlpha
    ctx.fillStyle = look.secondary
    ctx.font = `400 ${subSz}px ${UI_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(copy.subline, x, y + subDy)
    ctx.restore()
  }
}

/**
 * Paint the 1200 x 900 (4:3) landscape In the Jar card at `scale` (2x -> 2400 x 1800 PNG).
 * Exact coordinates match Plan Section 4.1 and `REF/card.js`.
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
    goodImage?: HTMLCanvasElement | null
    /** Paint card surface ground (true for PNG/GIF/MP4 exports; false on live transparent stage over `tc-card`). */
    paintSurface?: boolean
    rendererScale?: number
  }
): void {
  const look = CARD_LOOKS[frame.look]
  const isExample = opts?.isExample ?? false
  const eurRegion = opts?.eurRegion ?? 'EUR'
  const copy = jarCopy(input, frame.layout, isExample, eurRegion)

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'

  // 1. Surface ground (exports/previews) or transparent over `tc-card` (live page)
  if (opts?.paintSurface !== false) {
    paintGround(ctx, frame.look, LANDSCAPE_STAGE.w, LANDSCAPE_STAGE.h)
  } else {
    ctx.clearRect(0, 0, LANDSCAPE_STAGE.w, LANDSCAPE_STAGE.h)
  }

  // 2. Glass column, floor mirror/shadow, and bent year leader lines
  const { frontFootY } = paintColumnStage(ctx, frame, copy, LANDSCAPE_STAGE, renderer, scale, {
    drawAmounts: true,
    rendererScale: opts?.rendererScale,
  })

  // 3. Right editorial ledger (x = 716..1128)
  const X = 716
  const X1 = 1128
  const room = X1 - X
  const isShares = input.display === 'shares'
  const base = isShares ? 392 : 212

  paintSteppedHeadline(ctx, input, frame, copy, X, base, 112, 60, room, 28, 46)

  // Goods / stats rows separated by hairlines (fade in after last token lands; never roll)
  const rows = copy.cardRows.slice(0, 2)
  if (rows.length > 0 && frame.pose.goods >= 0.01) {
    ctx.save()
    ctx.globalAlpha = frame.pose.goods
    let y = base + 100
    for (const row of rows) {
      ctx.strokeStyle = look.rule
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(X, Math.round(y) + 0.5)
      ctx.lineTo(X1, Math.round(y) + 0.5)
      ctx.stroke()

      ctx.fillStyle = look.text
      fitText(ctx, row.landscapeBig, 500, DISPLAY_FONT, 40, 26, room)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(row.landscapeBig, X, y + 52)

      ctx.fillStyle = look.secondary
      ctx.font = `400 23px ${UI_FONT}`
      ctx.fillText(row.landscapeSub, X, y + 84)
      y += 108
    }
    ctx.restore()
  }

  // 4. First good photograph (or custom initial disc) standing on the jar's own floor line
  if (copy.scaleObject) {
    paintFloorGood(
      ctx,
      frame.look,
      copy.scaleObject,
      input.customGood.name,
      opts?.goodImage ?? null,
      LANDSCAPE_STAGE.objectCenterX,
      frontFootY - 6,
      LANDSCAPE_STAGE.objectMaxWidth,
      LANDSCAPE_STAGE.objectMaxHeight,
      40
    )
  }

  // 5. Footer at baseline 862: unit legend left, true blue mark + tokencircles.com right
  const fz = 22
  ctx.fillStyle = look.secondary
  ctx.font = `400 ${fz}px ${UI_FONT}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillText(copy.footerLeft, 76, 862)

  ctx.textAlign = 'right'
  const urlW = ctx.measureText(copy.footerRight).width
  ctx.fillText(copy.footerRight, X1, 862)
  paintLogoMark(ctx, X1 - urlW - fz * 1.05, 862 - fz * 0.34, fz * 1.35, frame.look)

  ctx.restore()
}
