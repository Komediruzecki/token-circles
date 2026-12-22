import {
  cellCenter,
  STAMP_H,
  STAMP_W,
  STAMP_X,
  STAMP_Y,
  TOKEN_RADIUS,
  TRAY_RADIUS,
  TRAY_SIZE,
  TRAY_X,
  TRAY_Y,
  WELL_RADIUS,
} from '../card/geometry'
import { drawTokenFace } from '../faces'
import { CARD_PALETTES } from '../tones'
import type { TokenFaceSpec } from '../faces'
import type { ThemePolarity } from '../model'
import type { TokenSide, TrayFrame, TrayRenderer } from './types'

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function tokenHex(side: TokenSide, theme: ThemePolarity): string {
  const pal = CARD_PALETTES[theme]
  if (side.kind === 'kept') return pal.kept
  if (side.kind === 'short') return pal.short
  if (side.kind === 'blank') return pal.blankToken
  return pal.tones[side.tone]
}

/**
 * Immediate 2D canvas tray renderer. Paints on first frame before Three.js finishes loading and
 * acts as an automatic lossless fallback if WebGL is unavailable or its context is lost.
 */
export function createFlatTrayRenderer(initialTheme: ThemePolarity): TrayRenderer {
  const canvas = document.createElement('canvas')
  let theme: ThemePolarity = initialTheme
  let faces: readonly TokenFaceSpec[] = []

  const draw = (frame: TrayFrame, pxPerUnit: number): CanvasImageSource => {
    const w = Math.max(1, Math.round(STAMP_W * pxPerUnit))
    const h = Math.max(1, Math.round(STAMP_H * pxPerUnit))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return canvas

    const pal = CARD_PALETTES[theme]
    ctx.setTransform(pxPerUnit, 0, 0, pxPerUnit, 0, 0)
    ctx.clearRect(0, 0, STAMP_W, STAMP_H)
    ctx.translate(-STAMP_X, -STAMP_Y)

    // Tray body with subtle drop shadow (porcelain shadow on light, crisp anodized bezel on dark)
    ctx.save()
    roundRectPath(ctx, TRAY_X, TRAY_Y, TRAY_SIZE, TRAY_SIZE, TRAY_RADIUS)
    if (theme === 'light') {
      ctx.shadowColor = 'rgba(110, 130, 178, 0.22)'
      ctx.shadowBlur = 18 * pxPerUnit
      ctx.shadowOffsetX = 6 * pxPerUnit
      ctx.shadowOffsetY = 9 * pxPerUnit
    } else {
      ctx.shadowColor = 'rgba(2, 4, 12, 0.5)'
      ctx.shadowBlur = 12 * pxPerUnit
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 5 * pxPerUnit
    }
    ctx.fillStyle = pal.trayBody
    ctx.fill()
    ctx.restore()

    // Tray crisp bezel
    ctx.save()
    roundRectPath(ctx, TRAY_X, TRAY_Y, TRAY_SIZE, TRAY_SIZE, TRAY_RADIUS)
    ctx.strokeStyle = pal.trayBezel
    ctx.lineWidth = theme === 'dark' ? 2.5 : 2
    ctx.stroke()
    ctx.restore()

    // 100 carved recessed circular wells
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const pt = cellCenter(c, r)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, WELL_RADIUS, 0, Math.PI * 2)
        ctx.fillStyle = pal.wellFloor
        ctx.fill()
        ctx.strokeStyle = pal.wellRim
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }

    // Shallow overflow rail behind column 10 (x 658..720) whenever overflow tokens exist
    let overflowAlpha = frame.activeModel.overflowMore > 0 ? frame.claimAlpha : 0
    for (const pose of frame.tokens) {
      if (pose.col === 10 && pose.visible && pose.pop > overflowAlpha) {
        overflowAlpha = pose.pop
      }
    }
    if (overflowAlpha > 0.01) {
      ctx.save()
      ctx.globalAlpha = overflowAlpha
      roundRectPath(ctx, 658, TRAY_Y, 62, TRAY_SIZE, 16)
      ctx.fillStyle = pal.wellFloor
      ctx.fill()
      ctx.strokeStyle = pal.wellRim
      ctx.lineWidth = 1.25
      ctx.stroke()
      ctx.restore()
    }

    // Tokens (100 in tray + optional copper column)
    for (const pose of frame.tokens) {
      if (!pose.visible || pose.pop <= 0.01) continue
      const pt = cellCenter(pose.col, pose.row)
      const angle = pose.turn * Math.PI
      const scaleX = Math.max(0.06, Math.abs(Math.cos(angle))) * pose.pop
      const scaleY = pose.pop
      const side = pose.turn > 0.5 ? pose.back : pose.front
      const fill = tokenHex(side, theme)

      ctx.save()
      ctx.translate(pt.x, pt.y)

      // Orbit Dark kept internal halo (contained within 5 units, never past bezel)
      if (theme === 'dark' && side.kind === 'kept') {
        const halo = ctx.createRadialGradient(0, 0, TOKEN_RADIUS * 0.78, 0, 0, TOKEN_RADIUS + 5)
        halo.addColorStop(0, 'rgba(125, 255, 176, 0.14)')
        halo.addColorStop(1, 'rgba(125, 255, 176, 0)')
        ctx.fillStyle = halo
        ctx.beginPath()
        ctx.arc(0, 0, TOKEN_RADIUS + 5, 0, Math.PI * 2)
        ctx.fill()
      }

      // Drop shadow on tray floor
      ctx.save()
      ctx.scale(scaleX, scaleY)
      ctx.beginPath()
      ctx.arc(
        theme === 'dark' ? 1.8 : 3.2,
        theme === 'dark' ? 2.6 : 4.2,
        TOKEN_RADIUS,
        0,
        Math.PI * 2
      )
      ctx.fillStyle = theme === 'dark' ? 'rgba(5, 7, 15, 0.52)' : 'rgba(127, 147, 196, 0.30)'
      ctx.fill()

      // Main flat token face (exact hex in centre >= 0.55 radius)
      ctx.beginPath()
      ctx.arc(0, 0, TOKEN_RADIUS, 0, Math.PI * 2)
      ctx.fillStyle = fill
      ctx.fill()

      // Subtle bevel rim ring outside 0.72 radius so centre hex stays pure
      const bevel = ctx.createRadialGradient(
        -TOKEN_RADIUS * 0.25,
        -TOKEN_RADIUS * 0.25,
        TOKEN_RADIUS * 0.62,
        0,
        0,
        TOKEN_RADIUS
      )
      bevel.addColorStop(0, 'rgba(255, 255, 255, 0)')
      bevel.addColorStop(0.75, 'rgba(0, 0, 0, 0)')
      bevel.addColorStop(1, theme === 'dark' ? 'rgba(4, 8, 22, 0.34)' : 'rgba(16, 24, 48, 0.14)')
      ctx.fillStyle = bevel
      ctx.fill()

      // Upper-left specular arc
      ctx.beginPath()
      ctx.arc(0, 0, TOKEN_RADIUS - 1.4, Math.PI * 0.98, Math.PI * 1.56)
      ctx.strokeStyle =
        side.kind === 'kept' && theme === 'light'
          ? 'rgba(255, 255, 255, 0.55)'
          : 'rgba(255, 255, 255, 0.28)'
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      ctx.stroke()

      // Struck/inlaid icon on spent & short tokens only (never on kept)
      if ((side.kind === 'spent' || side.kind === 'short') && side.faceIndex >= 0) {
        const spec = faces[side.faceIndex]
        if (spec) {
          drawTokenFace(ctx, spec, 0, 0, 30, pal.icon)
        }
      }

      ctx.restore()
      ctx.restore()
    }

    return canvas
  }

  return {
    kind: 'flat',
    setTheme(next) {
      theme = next
    },
    setFaces(next) {
      faces = next
    },
    draw,
    dispose() {
      canvas.width = 0
      canvas.height = 0
    },
  }
}
