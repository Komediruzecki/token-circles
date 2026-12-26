/**
 * Shared 2D canvas primitives for public card grounds, contact shadows, reflections,
 * fitted headings, and the true blue Token Circles mark.
 */
import { MARK } from '../../components/Logo'
import { CARD_LOOKS } from './cardLooks'
import type { ThemeId } from '../../core/themes'

const TAU = Math.PI * 2
const MARK_TURN_RAD = (MARK.ring.turn * Math.PI) / 180
const MARK_RING_ARC = 118 / MARK.ring.r

export function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/**
 * Paint a card's lit surface ground (exports and share preview only; live canvases stay clear
 * over `tc-card` or the page's Ground).
 */
export function paintGround(
  ctx: CanvasRenderingContext2D,
  lookId: ThemeId,
  w: number,
  h: number
): void {
  const look = CARD_LOOKS[lookId]
  ctx.fillStyle = look.card
  ctx.fillRect(0, 0, w, h)

  const lx = w * look.lampAt[0]
  const ly = h * look.lampAt[1]
  const lampGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.hypot(w, h) * 0.78)
  lampGrad.addColorStop(0, rgba(look.lamp, look.lampAlphas[0]))
  lampGrad.addColorStop(0.45, rgba(look.lamp, look.lampAlphas[1]))
  lampGrad.addColorStop(1, rgba(look.lamp, look.lampAlphas[2]))
  ctx.fillStyle = lampGrad
  ctx.fillRect(0, 0, w, h)

  const lowGrad = ctx.createLinearGradient(0, 0, 0, h)
  lowGrad.addColorStop(0, rgba(look.ground, 0))
  lowGrad.addColorStop(1, rgba(look.ground, look.groundFade))
  ctx.fillStyle = lowGrad
  ctx.fillRect(0, 0, w, h)
}

/** Paint a radial elliptical shadow or light cast on the floor. */
export function paintShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  stops: ReadonlyArray<readonly [number, string]>
): void {
  if (rx <= 0 || ry <= 0) return
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(rx, ry)
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color)
  }
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(0, 0, 1, 0, TAU)
  ctx.fill()
  ctx.restore()
}

let mirrorCanvas: HTMLCanvasElement | null = null

/** Flip a bottom slice of `src` vertically with an alpha fade and stamp it beneath the object. */
export function paintMirror(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource & { width: number; height: number },
  sy: number,
  sh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number
): void {
  if (sh <= 0 || h <= 0 || w <= 0 || alpha <= 0 || src.width <= 0 || src.height <= 0) return
  if (typeof document === 'undefined') return
  const mh = Math.max(1, Math.round(sh))
  const mw = Math.max(1, src.width)
  if (!mirrorCanvas) mirrorCanvas = document.createElement('canvas')
  if (mirrorCanvas.width !== mw || mirrorCanvas.height !== mh) {
    mirrorCanvas.width = mw
    mirrorCanvas.height = mh
  }
  const mctx = mirrorCanvas.getContext('2d')
  if (!mctx) return

  mctx.clearRect(0, 0, mw, mh)
  mctx.save()
  mctx.globalCompositeOperation = 'source-over'
  mctx.scale(1, -1)
  mctx.drawImage(src, 0, sy, src.width, sh, 0, -mh, mw, mh)
  mctx.restore()

  mctx.save()
  mctx.globalCompositeOperation = 'destination-in'
  const fade = mctx.createLinearGradient(0, 0, 0, mh)
  fade.addColorStop(0, `rgba(0,0,0,${alpha})`)
  fade.addColorStop(0.55, `rgba(0,0,0,${alpha * 0.28})`)
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  mctx.fillStyle = fade
  mctx.fillRect(0, 0, mw, mh)
  mctx.restore()

  ctx.drawImage(mirrorCanvas, x, y, w, h)
}

/** Step font size down in 1 px increments from `max` to `min` until `text` fits `room`. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  face: string,
  max: number,
  min: number,
  room: number
): number {
  let size = max
  ctx.font = `${weight} ${size}px ${face}`
  while (size > min && ctx.measureText(text).width > room) {
    size -= 1
    ctx.font = `${weight} ${size}px ${face}`
  }
  return size
}

/**
 * Paint the Token Circles brand mark (`components/Logo.tsx` MARK): blue in every look,
 * satellite in the look's `--accent-warm`, no stroke thinner than one device pixel.
 */
export function paintLogoMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  lookId: ThemeId
): void {
  const look = CARD_LOOKS[lookId]
  ctx.save()
  ctx.translate(cx - size / 2, cy - size / 2)
  ctx.scale(size / 96, size / 96)

  const grad = ctx.createLinearGradient(14, 10, 84, 88)
  grad.addColorStop(0, '#93b4ff')
  grad.addColorStop(1, '#3b6fe0')
  ctx.strokeStyle = grad
  ctx.fillStyle = grad
  ctx.lineCap = 'round'

  const baseAlpha = ctx.globalAlpha
  const tf = typeof ctx.getTransform === 'function' ? ctx.getTransform() : undefined
  const scaleX = tf ? Math.abs(tf.a) : 1
  const px = scaleX > 0 ? 1 / scaleX : 1

  ctx.globalAlpha = baseAlpha * 0.4
  ctx.lineWidth = Math.max(2.8, px)
  ctx.beginPath()
  ctx.arc(48, 48, MARK.orbit, 0, TAU)
  ctx.stroke()

  ctx.globalAlpha = baseAlpha * 0.75
  ctx.lineWidth = Math.max(MARK.ring.stroke, px)
  ctx.beginPath()
  ctx.arc(48, 48, MARK.ring.r, MARK_TURN_RAD, MARK_TURN_RAD + MARK_RING_ARC)
  ctx.stroke()

  ctx.globalAlpha = baseAlpha
  ctx.beginPath()
  ctx.arc(48, 48, MARK.core, 0, TAU)
  ctx.fill()

  ctx.fillStyle = look.warm
  ctx.beginPath()
  ctx.arc(
    48 + MARK.satellite.x,
    48 + MARK.satellite.y,
    Math.max(MARK.satellite.r, 1.2 * px),
    0,
    TAU
  )
  ctx.fill()

  ctx.restore()
}
