import { formatMoneyWhole } from '../../whereItWent/copy'
import { CARD_PALETTES } from '../../whereItWent/tones'
import { COL_WIN_BELOW_FOOT, COL_WIN_HALF_W, columnWindow, layerScreenY } from '../column/geometry'
import { getLoadedCustomScaleCoin } from '../scale/customCoinLoader'
import { SCALE_PLATES } from '../scale/scaleObjects'
import type { CardStageGeometry } from '../column/geometry'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarCopy } from '../copy'
import type { GoodId, JarInput } from '../model'

const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'

export interface ColumnPaintExtras {
  /** Preloaded photographic scale plate image (null if omitted, still loading, or `custom`). */
  plateImage?: HTMLImageElement | null
  /** Index of layer currently hovered/focused on desktop (draws hairline connector). */
  highlightLayerIndex?: number | null
  /** Whether to draw right-aligned amount labels onto the canvas (true for cards, false on phone HTML overlay). */
  drawAmounts?: boolean
  /** Custom initial struck onto the live 3D copper token when `scaleObject === 'custom'`. */
  customInitial?: string
  /** Pre-rendered live 3D custom copper coin bitmap when `scaleObject === 'custom'`. */
  customCoinBitmap?: HTMLCanvasElement | null
}

/**
 * Draw a tight grounded Patina contact shadow under the glass column foot (ends strictly within
 * 18 column units of the foot so ground pixels outside stay pure flat ground colour).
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

  let objW = scaleObject ? stage.objectMaxWidth * SCALE_PLATES[scaleObject].widthFactor : 0
  // Custom coin bitmap (640x512) includes right-side transparent shadow margin; use solid body span (~68%) for collision check
  const solidFrac = scaleObject === 'custom' ? 0.68 : 1.0
  const maxAmtW = measureMaxAmount(fontSize)
  const roomForAmount = stage.amountRight - (stage.objectLeft + objW * solidFrac + gapMin)
  if (scaleObject && roomForAmount < maxAmtW) {
    const minObjW = objW * 0.6
    const neededSolidW = stage.amountRight - maxAmtW - gapMin - stage.objectLeft
    const neededObjW = Math.max(minObjW, neededSolidW / solidFrac)
    objW = Math.min(objW, Math.max(minObjW, neededObjW))
  }

  const minFont = Math.max(12, Math.round(stage.amountFontSize * 0.62))
  const safeLeftEdge = scaleObject
    ? Math.max(colRight + gapMin, stage.objectLeft + objW * solidFrac * 0.78)
    : colRight + gapMin
  while (fontSize > minFont && stage.amountRight - measureMaxAmount(fontSize) < safeLeftEdge) {
    fontSize -= 1
  }

  while (fontSize > 11 && stage.amountRight - measureMaxAmount(fontSize) < colRight + 10) {
    fontSize -= 1
  }

  return { amountFontSize: fontSize, objectWidth: objW }
}

/**
 * Shared Core Sample stage painter: paints grounded glass shadow, stamps the glass column 1:1 in
 * pixel space, aligns the photographic scale plate (or live 3D custom copper coin) cleanly on its
 * `footRow` with zero painted contact-shadow ellipse, and optionally paints live right-aligned
 * tabular layer amounts synced to `frame.layerCents`.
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

  // 2. Stationary scale item beside column foot (aligned strictly by measured `footRow`,
  //    keeping the real photographed shadow with NO synthetic painted ellipse underneath).
  if (copy.scaleObject && frame.objectAlpha > 0.01) {
    const spec = SCALE_PLATES[copy.scaleObject]
    const drawW = objectWidth
    const drawH = drawW * (spec.height / spec.width)
    const ox = copy.scaleObject === 'custom' ? stage.objectLeft - drawW * 0.06 : stage.objectLeft
    const oy = stage.footY - drawH * (spec.footRow / spec.height)

    if (copy.scaleObject === 'custom') {
      const customBmp =
        extras?.customCoinBitmap ??
        getLoadedCustomScaleCoin(extras?.customInitial ?? 'I', input.theme)
      if (customBmp) {
        ctx.save()
        ctx.globalAlpha = frame.objectAlpha
        ctx.drawImage(customBmp, ox, oy, drawW, drawH)
        ctx.restore()
      }
    } else if (extras?.plateImage) {
      ctx.save()
      ctx.globalAlpha = frame.objectAlpha
      ctx.drawImage(extras.plateImage, ox, oy, drawW, drawH)
      ctx.restore()
    }
  }

  // 3. Stamp column synchronously 1:1 in pixel space (zero resample blur)
  const colSource = renderer.draw(frame, k * scale)
  const destX = Math.round((stage.colCenterX - COL_WIN_HALF_W * k) * scale)
  const destY = Math.round((stage.footY - (win.h - COL_WIN_BELOW_FOOT) * k) * scale)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(colSource, destX, destY)
  ctx.restore()

  // 4. Right-aligned tabular stratum amounts (live-synced to `frame.layerCents` when amounts visible)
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

      const liveCents = frame.layerCents[i]
      const valueText =
        input.display === 'amounts' && liveCents !== undefined && liveCents !== layer.cents
          ? formatMoneyWhole(liveCents, input.currency)
          : labelCopy.value

      const cy = layerScreenY(stage.footY, layer.midY, k)
      const isHi = extras?.highlightLayerIndex === i
      const dimVal =
        extras?.highlightLayerIndex !== undefined && extras.highlightLayerIndex !== null && !isHi
          ? 0.45
          : 1

      ctx.save()
      ctx.globalAlpha = alpha * dimVal

      if (isHi) {
        const valW = ctx.measureText(valueText).width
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
      ctx.fillText(valueText, stage.amountRight, cy)
      ctx.restore()
    }
  }
}
