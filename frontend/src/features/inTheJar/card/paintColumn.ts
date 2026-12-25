import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { paintMirror, paintShadow, rgba } from '../../publicCards/paintSurface'
import {
  COL_WIN_BELOW_FOOT,
  COL_WIN_HALF_W,
  columnWindow,
  COS_PITCH,
  layerScreenY,
  resolveLeaderYs,
  SIN_PITCH,
} from '../column/geometry'
import { GLASS_LOOKS } from '../column/looks'
import { GOOD_PHOTOS } from '../scale/goodsImages'
import { paintInitialDisc } from '../scale/initialDisc'
import type { ThemeId } from '../../../core/themes'
import type { CardStageGeometry } from '../column/geometry'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarCopy } from '../copy'
import type { GoodId } from '../model'

const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

export interface ColumnPaintExtras {
  /** Whether to draw right-aligned amount text onto the canvas (true for cards, false on phone HTML bands). */
  drawAmounts?: boolean
  /** Override renderer scale (e.g. cap to 2x while moving on slow phones). */
  rendererScale?: number
}

/**
 * Paint a studio good cut-out (or flat initial disc for `custom`) standing on `footY`
 * with its look-matched contact shadow and floor mirror reflection.
 */
export function paintFloorGood(
  ctx: CanvasRenderingContext2D,
  lookId: ThemeId,
  goodId: GoodId,
  customName: string,
  goodCanvas: HTMLCanvasElement | null,
  cx: number,
  footY: number,
  maxW: number,
  maxH: number,
  mirrorH = 40
): void {
  if (goodId === 'custom') {
    const diameter = Math.min(maxW * 0.72, maxH * 0.82)
    paintInitialDisc(ctx, cx, footY, diameter, customName, lookId, true)
    return
  }
  if (!goodCanvas || goodCanvas.width <= 0 || goodCanvas.height <= 0) return

  const look = CARD_LOOKS[lookId]
  const glass = GLASS_LOOKS[lookId]
  const spec = GOOD_PHOTOS[goodId]
  const s = Math.sign(glass.toward[0]) || 1

  // Fit inside maxW x maxH while preserving true studio aspect ratio
  const fit = Math.min(maxW / spec.w, maxH / spec.h)
  const w = spec.w * fit
  const h = spec.h * fit
  const footRatio = spec.foot / spec.h
  const topY = footY - h * footRatio

  // Contact shadow away from the lamp (Plan Section 4.4)
  paintShadow(ctx, cx - 0.09 * w * s, footY - 0.05 * h, w * 0.6, h * 0.15, [
    [0, rgba(look.shade, look.light ? 0.55 : 0.85)],
    [0.55, rgba(look.shade, look.light ? 0.24 : 0.48)],
    [1, rgba(look.shade, 0)],
  ])

  // Subtle floor reflection below the contact line
  if (mirrorH > 0) {
    const mh = Math.min(mirrorH, h * footRatio)
    const srcSliceH = (mh / h) * goodCanvas.height
    const srcStartY = Math.max(0, goodCanvas.height * footRatio - srcSliceH)
    paintMirror(
      ctx,
      goodCanvas,
      srcStartY,
      srcSliceH,
      cx - w / 2,
      footY - h * 0.03,
      w,
      mh,
      look.light ? 0.16 : 0.26
    )
  }

  ctx.drawImage(goodCanvas, cx - w / 2, topY, w, h)
}

/**
 * Shared glass jar stage painter in exact Section 3 & 4 order:
 * 1. Contact shadow ellipse away from lamp
 * 2. Coloured glass light cast ellipse
 * 3. Bottom floor mirror (40 u card, 26 u phone)
 * 4. Back rim lines (1.25 px)
 * 5. Glass token bitmap stamped cleanly at exact device pixels
 * 6. Front rim and foot lines (1.25 px)
 * 7. Bent leader lines, year/goal labels, and right-aligned amounts
 */
export function paintColumnStage(
  ctx: CanvasRenderingContext2D,
  frame: ColumnFrame,
  copy: JarCopy,
  stage: CardStageGeometry,
  renderer: ColumnRenderer,
  scale: number,
  extras?: ColumnPaintExtras
): { frontFootY: number } {
  const look = CARD_LOOKS[frame.look]
  const glass = GLASS_LOOKS[frame.look]
  const pose = frame.pose
  const k = stage.pxPerUnit
  const cx = stage.colCenterX
  const foot = stage.footY
  const s = Math.sign(glass.toward[0]) || 1
  const frontFootY = foot + 100 * SIN_PITCH * k
  const win = columnWindow(pose.h)

  // Render glass token bitmap first so mirror & main stamp share one draw call
  const renderScale = extras?.rendererScale ?? scale
  const colSource = renderer.draw(frame, k * renderScale)
  const W = win.w * k
  const H = win.h * k
  const bottom = foot + COL_WIN_BELOW_FOOT * k

  // 1. Contact shadow falling away from the lamp
  paintShadow(ctx, cx - 26 * s * k, foot + 5 * k, 150 * k, 33 * k, [
    [0, rgba(look.shade, look.light ? 0.4 : 0.72)],
    [0.62, rgba(look.shade, look.light ? 0.2 : 0.46)],
    [1, rgba(look.shade, 0)],
  ])

  // 2. Coloured light cast through the glass (grows with first 12 visible tokens)
  const visibleCount = pose.tokens.filter((t) => t.alpha > 0.5).length
  const full = Math.min(1, visibleCount / 12)
  if (full > 0.01) {
    paintShadow(ctx, cx - 62 * s * k, foot + 12 * k, 96 * k, 17 * k, [
      [0, rgba(glass.old, (look.light ? 0.3 : 0.42) * full)],
      [0.5, rgba(glass.old, (look.light ? 0.12 : 0.16) * full)],
      [1, rgba(glass.old, 0)],
    ])
  }

  // 3. Mirror of the lowest 40 units (26 on phone) beneath the front foot
  const srcWithSize = colSource as CanvasImageSource & { width?: number; height?: number }
  if (
    stage.mirrorUnits > 0 &&
    typeof srcWithSize.width === 'number' &&
    typeof srcWithSize.height === 'number' &&
    srcWithSize.width > 0 &&
    srcWithSize.height > 0
  ) {
    const srcPxPerUnit = srcWithSize.width / win.w
    const srcScale = srcPxPerUnit / k
    const mhSrc = stage.mirrorUnits * srcPxPerUnit
    const sy = Math.max(0, srcWithSize.height - (bottom - frontFootY) * srcScale - mhSrc)
    paintMirror(
      ctx,
      srcWithSize as CanvasImageSource & { width: number; height: number },
      sy,
      mhSrc,
      cx - W / 2,
      frontFootY,
      W,
      stage.mirrorUnits * k,
      look.light ? 0.22 : 0.34
    )
  }

  // 4. Back half of the rim behind falling tokens (1.25 px)
  const rimY = foot - pose.h * COS_PITCH * k
  const rimInk = look.light ? '#8d7f6c' : look.lamp
  const drawRim = (y: number, r: number, a0: number, a1: number, alpha: number) => {
    ctx.strokeStyle = rgba(rimInk, alpha)
    ctx.beginPath()
    ctx.ellipse(cx, y, r * k, r * SIN_PITCH * k, 0, a0, a1)
    ctx.stroke()
  }
  ctx.lineWidth = 1.25
  drawRim(rimY, 99.4, Math.PI, Math.PI * 2, look.light ? 0.34 : 0.3)
  drawRim(rimY, 95, Math.PI, Math.PI * 2, look.light ? 0.16 : 0.14)

  // 5. Stamp glass bitmap synchronously in device pixels (1:1 at full resolution)
  if (
    typeof srcWithSize.width === 'number' &&
    typeof srcWithSize.height === 'number' &&
    srcWithSize.width > 0 &&
    srcWithSize.height > 0
  ) {
    const destX = Math.round((cx - COL_WIN_HALF_W * k) * scale)
    const destY = Math.round((bottom - H) * scale)
    const destW = Math.round(W * scale)
    const destH = Math.round(H * scale)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (srcWithSize.width === destW && srcWithSize.height === destH) {
      ctx.drawImage(colSource, destX, destY)
    } else {
      ctx.drawImage(colSource, destX, destY, destW, destH)
    }
    ctx.restore()
  }

  // 6. Front rim and foot lines over the glass
  ctx.lineWidth = 1.25
  drawRim(rimY, 99.4, 0, Math.PI, 0.55)
  drawRim(rimY, 95, 0, Math.PI, look.light ? 0.22 : 0.2)
  drawRim(foot, 99.4, 0, Math.PI, look.light ? 0.45 : 0.42)

  // 7. Bent leader lines, year/goal labels, and right-aligned amounts
  if (copy.layers.length > 0 && !frame.layout.isEmpty) {
    const isGoal = Boolean(frame.plan.goal && frame.layout.layers.length > 0)
    const rawYs = frame.layout.layers.map((l) => layerScreenY(foot, l.midY, k))
    if (isGoal && frame.plan.goal) {
      rawYs.push(layerScreenY(foot, frame.plan.goal.y, k))
    }
    const topBound = layerScreenY(foot, pose.h, k) + 8
    const ys = resolveLeaderYs(rawYs, stage.minLabelGap, topBound, isGoal)

    const x0 = stage.leaderStartX
    const x1 = stage.leaderEndX
    const fy = stage.labelFontSize
    let fa = stage.amountFontSize

    // Shrink amount font slightly only if a very long currency string would touch the year label
    if (extras?.drawAmounts !== false) {
      const labelX = x1 + fy * 0.5
      let maxLabelW = 0
      ctx.font = `400 ${fy}px ${UI_FONT}`
      for (const l of copy.layers) {
        const lw = ctx.measureText(l.label).width
        if (lw > maxLabelW) maxLabelW = lw
      }
      const room = Math.max(48, stage.amountRight - (labelX + maxLabelW + 12))
      while (fa > Math.max(14, Math.round(stage.amountFontSize * 0.65))) {
        ctx.font = `500 ${fa}px ${UI_FONT}`
        let fits = true
        for (const l of copy.layers) {
          if (ctx.measureText(l.value).width > room) {
            fits = false
            break
          }
        }
        if (fits) break
        fa -= 1
      }
    }

    ctx.textBaseline = 'middle'
    for (let i = 0; i < copy.layers.length; i++) {
      const item = copy.layers[i]!
      const atY = rawYs[i]
      const labelY = ys[i]
      if (atY === undefined || labelY === undefined) continue
      const alpha = item.isGoalRef ? 1 : (pose.years[i] ?? 1)
      if (alpha < 0.01) continue

      ctx.save()
      ctx.globalAlpha = alpha

      // Bent leader polyline
      ctx.strokeStyle = rgba(look.secondary, 0.5)
      ctx.lineWidth = fy / 19
      ctx.beginPath()
      ctx.moveTo(x0, atY)
      ctx.lineTo(x0 + (x1 - x0) * 0.27, atY)
      ctx.lineTo(x1 - (x1 - x0) * 0.2, labelY)
      ctx.lineTo(x1, labelY)
      ctx.stroke()

      // Year or Saved/Goal label
      ctx.textAlign = 'left'
      ctx.fillStyle = look.secondary
      ctx.font = `400 ${fy}px ${UI_FONT}`
      ctx.fillText(item.label, x1 + fy * 0.5, labelY + 1)

      // Amount text (always painted on cards, and for non-editable Goal ref on phone)
      if (extras?.drawAmounts !== false || item.isGoalRef) {
        ctx.textAlign = 'right'
        ctx.fillStyle = look.text
        ctx.font = `500 ${fa}px ${UI_FONT}`
        ctx.fillText(item.value, stage.amountRight, labelY + 1)
      }

      ctx.restore()
    }
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
  }

  return { frontFootY }
}
