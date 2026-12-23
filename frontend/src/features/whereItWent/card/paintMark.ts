import { CARD_PALETTES } from '../tones'
import type { ThemePolarity } from '../model'

/**
 * Draw the Patina Token Circles mark directly on a 2D canvas: flat ink rings and core with the
 * theme's Copper satellite dot (zero blue gradients).
 */
export function paintBrandMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  theme: ThemePolarity
): void {
  const pal = CARD_PALETTES[theme]
  const s = size / 96
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(s, s)

  // Outer full ring r=37
  ctx.beginPath()
  ctx.arc(48, 48, 37, 0, Math.PI * 2)
  ctx.strokeStyle = pal.ink
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 2.8
  ctx.stroke()

  // Inner open orbital ring r=25, stroke-dasharray 118 28 rotated -24 deg
  ctx.save()
  ctx.translate(48, 48)
  ctx.rotate((-24 * Math.PI) / 180)
  ctx.beginPath()
  ctx.arc(0, 0, 25, 0, Math.PI * 2)
  ctx.strokeStyle = pal.ink
  ctx.globalAlpha = 0.8
  ctx.lineWidth = 3.6
  ctx.setLineDash([118, 28])
  ctx.stroke()
  ctx.restore()

  // Solid ink core r=10.5
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(48, 48, 10.5, 0, Math.PI * 2)
  ctx.fillStyle = pal.ink
  ctx.fill()

  // Copper satellite at (74, 21) r=4.5
  ctx.beginPath()
  ctx.arc(74, 21, 4.5, 0, Math.PI * 2)
  ctx.fillStyle = pal.markAccent
  ctx.fill()

  ctx.restore()
}
