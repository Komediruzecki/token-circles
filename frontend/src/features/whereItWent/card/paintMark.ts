import type { ThemePolarity } from '../model'

/**
 * Draw the Token Circles Orbit LogoMark directly on a 2D canvas (exact 96x96 geometry from
 * `components/Logo.tsx`), avoiding SVG-in-img rasterization and font/taint issues.
 */
export function paintBrandMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  theme: ThemePolarity
): void {
  const s = size / 96
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(s, s)

  const grad = ctx.createLinearGradient(0, 0, 96, 96)
  grad.addColorStop(0, '#93b4ff')
  grad.addColorStop(1, '#3b6fe0')

  // Outer full ring r=37
  ctx.beginPath()
  ctx.arc(48, 48, 37, 0, Math.PI * 2)
  ctx.strokeStyle = grad
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 2.8
  ctx.stroke()

  // Inner open orbital ring r=25, stroke-dasharray 118 28 rotated -24 deg
  ctx.save()
  ctx.translate(48, 48)
  ctx.rotate((-24 * Math.PI) / 180)
  ctx.beginPath()
  ctx.arc(0, 0, 25, 0, Math.PI * 2)
  ctx.strokeStyle = grad
  ctx.globalAlpha = 0.8
  ctx.lineWidth = 3.6
  ctx.setLineDash([118, 28])
  ctx.stroke()
  ctx.restore()

  // Luminous core r=10.5
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(48, 48, 10.5, 0, Math.PI * 2)
  ctx.fillStyle = grad
  ctx.fill()

  // Warm satellite at (74, 21) r=4.5
  ctx.beginPath()
  ctx.arc(74, 21, 4.5, 0, Math.PI * 2)
  ctx.fillStyle = theme === 'dark' ? '#f0a860' : '#d97f2e'
  ctx.fill()

  ctx.restore()
}
