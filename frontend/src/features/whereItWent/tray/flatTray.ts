import { TOKEN_R, trayPoint, trayWindow, WELL_R } from '../card/geometry'
import { CARD_PALETTES, hexToRgbTuple, metalOfKind } from '../tones'
import { paintCoin } from './coin2d'
import type { Axis } from '../card/geometry'
import type { TokenFaceSpec } from '../faces'
import type { ThemePolarity } from '../model'
import type { TrayFrame, TrayRenderer } from './types'

/**
 * Immediate 2D canvas tray renderer in the unified tray unit space.
 * Draws the 100 milled round wells (no outer slab, bezel, or halo) and paints every coin through
 * `paintCoin()` so first paint and WebGL fallback match the Patina alloy appearance cleanly.
 */
export function createFlatTrayRenderer(initialTheme: ThemePolarity): TrayRenderer {
  const canvas = document.createElement('canvas')
  let theme: ThemePolarity = initialTheme
  let faces: readonly TokenFaceSpec[] = []

  const draw = (frame: TrayFrame, pxPerUnit: number, axis: Axis = 'column'): CanvasImageSource => {
    const win = trayWindow(axis)
    const safePx = Math.max(0.1, pxPerUnit)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return canvas

    const pal = CARD_PALETTES[theme]
    const [sr, sg, sb] = hexToRgbTuple(pal.shadow)
    ctx.setTransform(safePx, 0, 0, safePx, 0, 0)
    ctx.clearRect(0, 0, win.w, win.h)

    // 100 milled circular wells directly on the transparent ground (no outer box or rail)
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const pt = trayPoint(c, r, axis)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, WELL_R, 0, Math.PI * 2)
        ctx.fillStyle = pal.wellFloor
        ctx.fill()

        // Upper-left shaded inner wall, lower-right lit catch lip
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, WELL_R - 0.75, Math.PI * 0.75, Math.PI * 1.75)
        ctx.strokeStyle = pal.wellShade
        ctx.lineWidth = 1.5
        ctx.stroke()

        ctx.beginPath()
        ctx.arc(pt.x, pt.y, WELL_R - 0.75, -Math.PI * 0.25, Math.PI * 0.75)
        ctx.strokeStyle = pal.wellLit
        ctx.lineWidth = 1.2
        ctx.stroke()
      }
    }

    // 100 tray coins + optional cuprite overflow slots
    const [offX, offY] = pal.shadowOffset
    for (let i = 0; i < frame.tokens.length; i++) {
      const pose = frame.tokens[i]!
      if (!pose.visible || pose.pop <= 0.01) continue
      const pt = trayPoint(pose.col, pose.row, axis)
      const angle = pose.turn * Math.PI
      const scaleX = Math.max(0.06, Math.abs(Math.cos(angle))) * pose.pop
      const scaleY = pose.pop
      const side = pose.turn > 0.5 ? pose.back : pose.front
      const metal = metalOfKind(side.kind, side.tone)
      const dim = frame.dim?.[i] ?? 0
      const face =
        (side.kind === 'spent' || side.kind === 'short') && side.faceIndex >= 0
          ? faces[side.faceIndex]
          : undefined

      ctx.save()
      ctx.translate(pt.x, pt.y)

      // Soft per-coin shadow
      const shadowAlpha = pal.shadowAlpha * (1 - 0.6 * dim)
      if (shadowAlpha > 0.01) {
        ctx.save()
        ctx.scale(scaleX, scaleY)
        ctx.beginPath()
        ctx.arc(offX, offY, TOKEN_R, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, ${shadowAlpha.toFixed(3)})`
        ctx.fill()
        ctx.restore()
      }

      ctx.scale(scaleX, scaleY)
      paintCoin(ctx, 0, 0, TOKEN_R, metal, theme, face, dim)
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
