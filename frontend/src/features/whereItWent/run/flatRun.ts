import { CARD_LOOKS } from '../../publicCards/cardLooks'
import { paintMintChip } from '../../publicCards/mint/chips'
import { rgba } from '../../publicCards/paintSurface'
import { trayWindow } from '../card/geometry'
import { RUN_LOOKS } from './looks'
import { buildRingProjection, projectWorldPoint } from './pick'
import { INNER_RING_SCALE, RING_R } from './ringLayout'
import { buildRestingRunPose } from './timeline'
import type { ThemeId } from '../../../core/themes'
import type { Axis } from '../card/geometry'
import type { TokenFaceSpec } from '../faces'
import type { TrayFrame, TrayRenderer } from '../tray/types'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

/**
 * Fast 2D canvas projection renderer for Where It Went: "Still Standing".
 * Paints transparently onto the card/page ground for instant first paint and WebGL fallback.
 */
export function createFlatRunRenderer(initialTheme: ThemeId): TrayRenderer {
  const canvas = document.createElement('canvas')
  let theme: ThemeId = initialTheme
  let faces: readonly TokenFaceSpec[] = []

  const draw = (frame: TrayFrame, pxPerUnit: number, axis: Axis = 'none'): CanvasImageSource => {
    const win = trayWindow(axis)
    const safePx = Math.max(0.25, pxPerUnit)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return canvas

    const cardLook = CARD_LOOKS[theme]
    const runLook = RUN_LOOKS[theme]
    const run = frame.run ?? buildRestingRunPose(frame.activeModel, () => -1, frame.dim, null)
    const cam = buildRingProjection(w / h, axis, run.hasOverflowArc)

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)

    // Circular groove on transparent floor over card/page ground
    const drawGroove = (radius: number, lineW: number) => {
      ctx.beginPath()
      const steps = 72
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2
        const pt = projectWorldPoint(cam, {
          x: -radius * Math.sin(a),
          y: 0,
          z: radius * Math.cos(a),
        })
        const sx = pt.u * w
        const sy = pt.v * h
        if (i === 0) ctx.moveTo(sx, sy)
        else ctx.lineTo(sx, sy)
      }
      ctx.strokeStyle = rgba(runLook.shade, runLook.groove)
      ctx.lineWidth = lineW
      ctx.stroke()
    }
    drawGroove(RING_R, Math.max(2, 6 * safePx))
    if (run.dualOrbit) {
      drawGroove(RING_R * INNER_RING_SCALE, Math.max(1.5, 4 * safePx))
    }

    // Center inlaid figure
    if (run.floorFigure !== null) {
      const ctr = projectWorldPoint(cam, { x: 0, y: 0, z: 6 })
      const sz = Math.round(112 * run.floorFigureScale * safePx)
      ctx.save()
      ctx.translate(ctr.u * w, ctr.v * h)
      ctx.scale(1, axis === 'column' ? 0.78 : 0.86)
      ctx.font = `600 ${sz}px ${DISPLAY_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle =
        run.floorTone === 'short'
          ? cardLook.short
          : run.floorTone === 'kept'
            ? cardLook.keptText
            : cardLook.secondary
      ctx.fillText(String(run.floorFigure), 0, 0)
      ctx.restore()
    }

    // Sort coins back-to-front by distance from camera so shingled runs overlap accurately
    const items = run.coins.map((c) => {
      const dx = c.pose.cx - cam.camPos.x
      const dy = c.pose.cy - cam.camPos.y
      const dz = c.pose.cz - cam.camPos.z
      const dist2 = dx * dx + dy * dy + dz * dz
      const proj = projectWorldPoint(cam, { x: c.pose.cx, y: c.pose.cy, z: c.pose.cz })
      return { coin: c, dist2, sx: proj.u * w, sy: proj.v * h }
    })
    items.sort((a, b) => b.dist2 - a.dist2)

    const fovScale = h / (2 * Math.tan((12 * Math.PI) / 180))
    for (const item of items) {
      const c = item.coin
      const dist = Math.sqrt(item.dist2)
      const rPx = Math.max(2.5, (c.coinRadius * fovScale) / dist)
      const dim = frame.dim?.[c.slotIndex] ?? c.dim
      const face = c.faceIndex >= 0 ? faces[c.faceIndex] : undefined
      const squashY = Math.max(0.32, Math.cos(((c.tiltDeg - 20) * Math.PI) / 180))
      ctx.save()
      ctx.translate(item.sx, item.sy)
      ctx.scale(1, Math.min(1, squashY))
      paintMintChip(ctx, 0, 0, rPx, c.metal, theme, face, dim, axis === 'column' ? 'card' : 'page')
      ctx.restore()
    }

    // Copper satellite ball in front gap
    if (run.ballVisible) {
      const bp = projectWorldPoint(cam, run.ballPos)
      const dist = Math.hypot(
        run.ballPos.x - cam.camPos.x,
        run.ballPos.y - cam.camPos.y,
        run.ballPos.z - cam.camPos.z
      )
      const br = Math.max(2, (11 * fovScale) / dist)
      paintMintChip(ctx, bp.u * w, bp.v * h, br, 0, theme)
    }

    ctx.restore()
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
