/**
 * Flat 2D initial disc for a user-defined custom good (no photograph, zero Three.js).
 * Radial gradient from (-0.3, -0.35), 1.5 px lamp rim, Jost 500 initial.
 */
import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { paintShadow, rgba } from '../../publicCards/paintSurface'
import { GLASS_LOOKS } from '../column/looks'
import type { ThemeId } from '../../../core/themes'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

export function initialCharFor(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'I'
  const first = Array.from(trimmed)[0] ?? 'I'
  return first.toUpperCase()
}

/** Paint a custom good's flat glass-tinted disc standing on `footY` with contact shadow. */
export function paintInitialDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  footY: number,
  diameter: number,
  customName: string,
  lookId: ThemeId,
  drawShadow = true
): void {
  const look = CARD_LOOKS[lookId]
  const glass = GLASS_LOOKS[lookId]
  const r = diameter * 0.5
  const cy = footY - r
  const s = Math.sign(glass.toward[0]) || 1

  if (drawShadow) {
    paintShadow(
      ctx,
      cx - 0.09 * diameter * s,
      footY - 0.05 * diameter,
      diameter * 0.6,
      diameter * 0.15,
      [
        [0, rgba(look.shade, look.light ? 0.55 : 0.85)],
        [0.55, rgba(look.shade, look.light ? 0.24 : 0.48)],
        [1, rgba(look.shade, 0)],
      ]
    )
  }

  ctx.save()
  const grad = ctx.createRadialGradient(cx - 0.3 * r, cy - 0.35 * r, r * 0.06, cx, cy, r * 1.15)
  if (look.light) {
    grad.addColorStop(0, glass.lamp)
    grad.addColorStop(0.55, '#ede6d8')
    grad.addColorStop(1, '#d8cebc')
  } else {
    grad.addColorStop(0, rgba(glass.young, 0.36))
    grad.addColorStop(0.45, rgba(glass.old, 0.34))
    grad.addColorStop(1, look.card)
  }

  // Base disc fill
  ctx.fillStyle = look.card
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()

  // 1.5 px rim in the look's lamp colour (with subtle stone-ink backup on light paper)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = look.light ? rgba('#8d7f6c', 0.55) : rgba(look.lamp, 0.6)
  ctx.beginPath()
  ctx.arc(cx, cy, r - 0.75, 0, Math.PI * 2)
  ctx.stroke()

  // Crisp Jost 500 initial
  const ch = initialCharFor(customName)
  const fontSize = Math.max(18, Math.round(diameter * 0.46))
  ctx.fillStyle = look.text
  ctx.font = `500 ${fontSize}px ${DISPLAY_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(ch, cx, cy + fontSize * 0.04)
  ctx.restore()
}
