import { CARD_PALETTES } from '../../whereItWent/tones'
import { COL_WIN_BELOW_FOOT, COL_WIN_HALF_W, columnWindow, layerScreenY } from '../column/geometry'
import { SCALE_PLATES } from '../scale/scaleObjects'
import type { CardStageGeometry } from '../column/geometry'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarCopy } from '../copy'
import type { GoodId, JarInput } from '../model'

const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'
const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

export interface ColumnPaintExtras {
  /** Preloaded scale plate image (null if omitted or still loading). */
  plateImage?: HTMLImageElement | null
  /** Index of layer currently hovered/focused on desktop (draws hairline connector). */
  highlightLayerIndex?: number | null
  /** Whether to draw right-aligned amount labels onto the canvas (true for cards, false on phone HTML overlay). */
  drawAmounts?: boolean
  /** Custom initial engraved onto the bronze custom token when `scaleObject === 'custom'`. */
  customInitial?: string
}

/**
 * Draw a tight grounded Patina contact shadow ending strictly within 18 column units of the foot
 * (so ground pixels outside the immediate shadow stay pure flat ground colour).
 */
function paintContactShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  footY: number,
  rx: number,
  ry: number,
  isDark: boolean,
  alpha = 1
): void {
  ctx.save()
  ctx.globalAlpha = alpha * (isDark ? 0.62 : 0.24)
  ctx.translate(cx, footY)
  ctx.scale(1, ry / Math.max(1, rx))
  const g = ctx.createRadialGradient(0, 0, rx * 0.25, 0, 0, rx)
  g.addColorStop(0, isDark ? '#020202' : '#1B1A17')
  g.addColorStop(0.72, isDark ? 'rgba(2, 2, 2, 0.55)' : 'rgba(27, 26, 23, 0.42)')
  g.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, rx, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export interface ObjectPlacement {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Compute non-overlapping placement for the scale object and amount font sizing so long amounts
 * (e.g. `CZK 12,345,678`) never collide with the glass cylinder or the scale object.
 */
export function resolveStagePlacements(
  ctx: CanvasRenderingContext2D,
  stage: CardStageGeometry,
  copy: JarCopy,
  scaleObject: GoodId | null
): { amountFontSize: number; objectWidth: number } {
  let fontSize = stage.amountFontSize
  const colRight = stage.colLeft + stage.colWidth
  const gapMin = Math.round(14 * stage.pxPerUnit)

  const measureMaxAmount = (sz: number): number => {
    ctx.font = `500 ${sz}px ${UI_FONT}`
    let maxW = 0
    for (const l of copy.layers) {
      const w = ctx.measureText(l.value).width
      if (w > maxW) maxW = w
    }
    return maxW
  }

  // First shrink the scale object down to 60% if needed to clear bottom-layer amounts
  let objW = scaleObject ? stage.objectMaxWidth * SCALE_PLATES[scaleObject].widthFactor : 0
  const maxAmtW = measureMaxAmount(fontSize)
  const roomForAmount = stage.amountRight - (stage.objectLeft + objW + gapMin)
  if (scaleObject && roomForAmount < maxAmtW) {
    const minObjW = objW * 0.6
    const neededObjW = Math.max(minObjW, stage.amountRight - maxAmtW - gapMin - stage.objectLeft)
    objW = Math.min(objW, Math.max(minObjW, neededObjW))
  }

  // Then shrink amount font size if still overlapping glass or shrunken object
  const minFont = Math.max(12, Math.round(stage.amountFontSize * 0.62))
  const safeLeftEdge = scaleObject
    ? Math.max(colRight + gapMin, stage.objectLeft + objW * 0.72)
    : colRight + gapMin
  while (fontSize > minFont && stage.amountRight - measureMaxAmount(fontSize) < safeLeftEdge) {
    fontSize -= 1
  }

  // Absolute guarantee: amount never crosses glass column right edge
  while (fontSize > 11 && stage.amountRight - measureMaxAmount(fontSize) < colRight + 10) {
    fontSize -= 1
  }

  return { amountFontSize: fontSize, objectWidth: objW }
}

/**
 * Shared Core Sample stage painter: paints grounded shadows, stamps the glass column 1:1 in pixel
 * space, draws the path-traced scale object beside the foot, and optionally paints right-aligned
 * tabular layer amounts (with hover/focus hairline connector on desktop).
 */
export function paintColumnStage(
  ctx: CanvasRenderingContext2D,
  input: JarInput,
  frame: ColumnFrame,
  copy: JarCopy,
  stage: CardStageGeometry,
  renderer: ColumnRenderer,
  scale: number,
  extras?: ColumnPaintExtras
): void {
  const pal = CARD_PALETTES[input.theme]
  const isDark = input.theme === 'dark'
  const k = stage.pxPerUnit
  const win = columnWindow(frame.columnHeight)

  // 1. Tight grounded contact shadow under glass foot (ends within 18 column units of foot)
  paintContactShadow(ctx, stage.colCenterX, stage.footY + 4 * k, (100 + 14) * k, 16 * k, isDark, 1)

  // Resolve non-overlapping object width and amount font size
  const { amountFontSize, objectWidth } = resolveStagePlacements(ctx, stage, copy, copy.scaleObject)

  // 2. Scale object resting beside column foot (with contact shadow + loop drop bounce)
  if (copy.scaleObject && extras?.plateImage && frame.objectAlpha > 0.01) {
    const spec = SCALE_PLATES[copy.scaleObject]
    const drawW = objectWidth
    const drawH = drawW * (spec.height / spec.width)
    const ox = stage.objectLeft
    const restBottomY = stage.footY + drawH * spec.footTrim
    const dropPx = frame.objectDropY * k
    const oy = restBottomY - drawH - dropPx

    // Contact shadow softens slightly when object is mid-drop
    const shadowTight = Math.max(0.25, 1 - frame.objectDropY / 42)
    paintContactShadow(
      ctx,
      ox + drawW * 0.5,
      stage.footY + 3 * k,
      drawW * 0.44 * shadowTight,
      11 * k,
      isDark,
      frame.objectAlpha * shadowTight
    )

    ctx.save()
    ctx.globalAlpha = frame.objectAlpha
    ctx.drawImage(extras.plateImage, ox, oy, drawW, drawH)

    // Engrave user's custom initial on the leaning bronze token at runtime
    if (copy.scaleObject === 'custom' && extras.customInitial) {
      const ch = extras.customInitial.slice(0, 1).toUpperCase()
      const cx = ox + drawW * 0.49
      const cy = oy + drawH * 0.51
      const sz = Math.round(drawW * 0.32)
      ctx.font = `600 ${sz}px ${DISPLAY_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = isDark ? 'rgba(245, 224, 178, 0.42)' : 'rgba(255, 245, 220, 0.52)'
      ctx.fillText(ch, cx, cy + 1.5)
      ctx.fillStyle = '#24180B'
      ctx.fillText(ch, cx, cy)
    }
    ctx.restore()
  }

  // 3. Stamp column synchronously 1:1 in pixel space (zero resample blur)
  const colSource = renderer.draw(frame, k * scale)
  const destX = Math.round((stage.colCenterX - COL_WIN_HALF_W * k) * scale)
  const destY = Math.round((stage.footY - (win.h - COL_WIN_BELOW_FOOT) * k) * scale)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(colSource, destX, destY)
  ctx.restore()

  // 4. Right-aligned tabular stratum amounts (for cards and desktop stage)
  if (extras?.drawAmounts !== false && copy.layers.length > 0) {
    const hairline = isDark ? '#35322C' : '#D9D6CE'
    ctx.font = `500 ${amountFontSize}px ${UI_FONT}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'

    for (let i = 0; i < frame.layout.layers.length; i++) {
      const layer = frame.layout.layers[i]!
      const labelCopy = copy.layers[i]
      if (!labelCopy) continue
      const alpha = frame.amountAlpha[i] ?? 1
      if (alpha <= 0.01) continue

      const cy = layerScreenY(stage.footY, layer.midY, k)
      const isHi = extras?.highlightLayerIndex === i
      const dimVal =
        extras?.highlightLayerIndex !== undefined && extras.highlightLayerIndex !== null && !isHi
          ? 0.45
          : 1

      ctx.save()
      ctx.globalAlpha = alpha * dimVal

      // Subtle hairline joining hovered/focused layer to its amount on desktop
      if (isHi) {
        const valW = ctx.measureText(labelCopy.value).width
        const lineStart = stage.colLeft + stage.colWidth + 10
        const lineEnd = stage.amountRight - valW - 14
        if (lineEnd > lineStart + 12) {
          ctx.strokeStyle = hairline
          ctx.lineWidth = 1.25
          ctx.beginPath()
          ctx.moveTo(lineStart, Math.round(cy) + 0.5)
          ctx.lineTo(lineEnd, Math.round(cy) + 0.5)
          ctx.stroke()
        }
      }

      ctx.fillStyle = pal.ink
      ctx.fillText(labelCopy.value, stage.amountRight, cy)
      ctx.restore()
    }
  }
}
