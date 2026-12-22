import { drawTokenFace } from '../faces'
import { CARD_PALETTES, METAL_KEPT, mixHex, scaleHex } from '../tones'
import type { TokenFaceSpec } from '../faces'
import type { ThemePolarity } from '../model'
import type { Metal } from '../tones'

/**
 * Paint one struck matte metal coin on a 2D canvas.
 * Shared by the 2D flat tray fallback, landscape list chips, and portrait key coins so every
 * alloy carries identical flat-face hue, metallic lit/shaded rims, and the kept relief ring.
 */
export function paintCoin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  metal: Metal,
  theme: ThemePolarity,
  face?: TokenFaceSpec,
  dim = 0
): void {
  const pal = CARD_PALETTES[theme]
  const rawBase = pal.metals[metal]
  const rawLit = mixHex(rawBase, '#FFFFFF', 0.35)
  const rawShade = scaleHex(rawBase, 0.62)
  const rawInk = pal.inks[metal]

  const dimAmt = Math.max(0, Math.min(1, dim)) * 0.72
  const base = dimAmt > 0.001 ? mixHex(rawBase, pal.ground, dimAmt) : rawBase
  const lit = dimAmt > 0.001 ? mixHex(rawLit, pal.ground, dimAmt) : rawLit
  const shade = dimAmt > 0.001 ? mixHex(rawShade, pal.ground, dimAmt) : rawShade
  const ink = dimAmt > 0.001 ? mixHex(rawInk, pal.ground, dimAmt) : rawInk

  ctx.save()

  // Main struck disc face (exact metal hex in the field)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = base
  ctx.fill()

  const rimWidth = Math.max(1, r * 0.1)
  const rimR = r - rimWidth * 0.5

  // Single continuous bevel rim stroke shaded diagonally from upper-left lit to lower-right shaded
  const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  grad.addColorStop(0, lit)
  grad.addColorStop(0.5, base)
  grad.addColorStop(1, shade)
  ctx.beginPath()
  ctx.arc(cx, cy, rimR, 0, Math.PI * 2)
  ctx.strokeStyle = grad
  ctx.lineWidth = rimWidth
  ctx.stroke()

  // Single struck concentric relief ring on Kept (Verdigris) for colour-blind distinction
  if (metal === METAL_KEPT) {
    const ringR = r * (12 / 23)
    const ringW = Math.max(0.8, r * 0.055)
    ctx.save()
    ctx.globalAlpha = 0.65
    ctx.beginPath()
    ctx.arc(cx, cy, ringR + ringW * 0.4, 0, Math.PI * 2)
    ctx.strokeStyle = shade
    ctx.lineWidth = ringW
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(cx, cy, ringR - ringW * 0.4, 0, Math.PI * 2)
    ctx.strokeStyle = lit
    ctx.lineWidth = ringW * 0.85
    ctx.stroke()
    ctx.restore()
  }

  // Struck icon (first coin of each group and list/key chips)
  if (face) {
    drawTokenFace(ctx, face, cx, cy, r * 1.2, ink)
  }

  ctx.restore()
}
