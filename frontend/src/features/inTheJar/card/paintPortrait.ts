import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { fitText, paintGround, paintLogoMark } from '../../publicCards/paintSurface'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { PORTRAIT_STAGE } from '../column/geometry'
import { jarCopy } from '../copy'
import { paintColumnStage, paintFloorGood } from './paintColumn'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarInput } from '../model'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

/**
 * Paint the 1080 x 1350 (4:5 feed-native) portrait In the Jar card at `scale`.
 * Exact coordinates match Plan Section 4.2 and `REF/card.js`.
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
    goodImage?: HTMLCanvasElement | null
    paintSurface?: boolean
    rendererScale?: number
  }
): void {
  const look = CARD_LOOKS[frame.look]
  const isExample = opts?.isExample ?? false
  const eurRegion = opts?.eurRegion ?? 'EUR'
  const copy = jarCopy(input, frame.layout, isExample, eurRegion)
  const pose = frame.pose

  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'

  // 1. Surface ground (exports & share preview)
  if (opts?.paintSurface !== false) {
    paintGround(ctx, frame.look, PORTRAIT_STAGE.w, PORTRAIT_STAGE.h)
  } else {
    ctx.clearRect(0, 0, PORTRAIT_STAGE.w, PORTRAIT_STAGE.h)
  }

  // 2. Headline (x = 72, baseline 186, Jost 600, 164 down to 84) & subline (+58, 36px)
  const useSteppedMoney = input.display === 'amounts' && !frame.layout.isEmpty && !frame.plan.goal
  const headSz = fitText(ctx, copy.headline, 600, DISPLAY_FONT, 164, 84, 936)
  const drawHead = (text: string, alpha: number) => {
    if (alpha < 0.01) return
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = look.text
    ctx.font = `600 ${headSz}px ${DISPLAY_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(text, 72 - headSz * 0.035, 186)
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
    ctx.font = `400 36px ${UI_FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(copy.subline, 72, 186 + 58)
    ctx.restore()
  }

  // 3. Glass column, floor mirror/shadow, and bent year leaders
  const { frontFootY } = paintColumnStage(ctx, frame, copy, PORTRAIT_STAGE, renderer, scale, {
    drawAmounts: true,
    rendererScale: opts?.rendererScale,
  })

  // 4. Goods / stats rows at x = 742..1008 from y = 424, 136 px apart
  const X = 742
  const X1 = 1008
  const room = X1 - X
  const rows = copy.cardRows.slice(0, 2)
  if (rows.length > 0 && pose.goods >= 0.01) {
    ctx.save()
    ctx.globalAlpha = pose.goods
    let y = 424
    for (const row of rows) {
      ctx.strokeStyle = look.rule
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(X, Math.round(y) + 0.5)
      ctx.lineTo(X1, Math.round(y) + 0.5)
      ctx.stroke()

      ctx.fillStyle = look.text
      fitText(ctx, row.landscapeBig, 500, DISPLAY_FONT, 44, 28, room)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(row.landscapeBig, X, y + 60)

      ctx.fillStyle = look.secondary
      fitText(ctx, row.landscapeSub, 400, UI_FONT, 28, 22, room)
      ctx.fillText(row.landscapeSub, X, y + 100)
      y += 136
    }
    ctx.restore()
  }

  // 5. First good photograph (or custom initial disc) standing at x = 866 on the floor line
  if (copy.scaleObject) {
    paintFloorGood(
      ctx,
      frame.look,
      copy.scaleObject,
      input.customGood.name,
      opts?.goodImage ?? null,
      PORTRAIT_STAGE.objectCenterX,
      frontFootY - 6,
      PORTRAIT_STAGE.objectMaxWidth,
      PORTRAIT_STAGE.objectMaxHeight,
      40
    )
  }

  // 6. Footer at baseline 1292 (28 px)
  const fz = 28
  ctx.fillStyle = look.secondary
  ctx.font = `400 ${fz}px ${UI_FONT}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillText(copy.footerLeft, 72, 1292)

  ctx.textAlign = 'right'
  const urlW = ctx.measureText(copy.footerRight).width
  ctx.fillText(copy.footerRight, X1, 1292)
  paintLogoMark(ctx, X1 - urlW - fz * 1.05, 1292 - fz * 0.34, fz * 1.35, frame.look)

  ctx.restore()
}
