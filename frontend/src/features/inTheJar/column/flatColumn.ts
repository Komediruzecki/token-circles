import { CARD_PALETTES, mixHex, scaleHex } from '../../whereItWent/tones'
import { agedMetalHex } from '../ageing'
import { GLASS_INNER_RADIUS, GLASS_OUTER_RADIUS, SOLID_BASE_UNITS } from '../model'
import { buildDiscEngravingCanvas } from './engraving'
import {
  COL_WIN_BELOW_FOOT,
  COL_WIN_HALF_W,
  columnWindow,
  COS_PITCH,
  refractX,
  SIN_PITCH,
} from './geometry'
import { buildCircleNoteCanvas } from './noteArt'
import { POUR_COIN_RADIUS } from './pourData'
import type { ThemePolarity } from '../../whereItWent/model'
import type { ColumnFrame, ColumnRenderer } from './types'

/**
 * Immediate 2D Canvas renderer for In the Jar: Core Sample.
 * Draws the exact same sliced pieces from `ColumnFrame` far-to-near using cached coin sprites,
 * curved cotton Circle notes, brushed-brass engraved discs, and Snell-refracted borosilicate glass.
 * Serves both first-paint (<16ms) and WebGL-less fallback.
 */
export function createFlatColumnRenderer(initialTheme: ThemePolarity): ColumnRenderer {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')

  let cachedTheme: ThemePolarity = initialTheme
  let noteCanvas: HTMLCanvasElement = buildCircleNoteCanvas(initialTheme)
  const discCache = new Map<string, HTMLCanvasElement>()
  const coinSpriteCache = new Map<string, HTMLCanvasElement>()

  const getDiscCanvas = (label: string, theme: ThemePolarity): HTMLCanvasElement => {
    const key = `${theme}:${label}`
    const hit = discCache.get(key)
    if (hit) return hit
    const built = buildDiscEngravingCanvas(label, theme)
    if (discCache.size > 24) discCache.clear()
    discCache.set(key, built)
    return built
  }

  /** Cache 48 coin sprites (12 tilt bins x 4 oxidation/alloy buckets) per theme for fast 2D paint. */
  const getCoinSprite = (theme: ThemePolarity, hex: string, tiltBin: number): HTMLCanvasElement => {
    const key = `${theme}:${hex}:${tiltBin}`
    const hit = coinSpriteCache.get(key)
    if (hit) return hit

    const size = 48
    const sprite = document.createElement('canvas')
    sprite.width = size
    sprite.height = size
    const sctx = sprite.getContext('2d')
    if (sctx) {
      const cx = size * 0.5
      const cy = size * 0.5
      const rx = 20
      const aspect = Math.max(0.24, Math.min(1, 0.24 + (tiltBin / 11) * 0.76))
      const ry = rx * aspect
      const edgeH = 4.6 * (1 - aspect * 0.65)

      // Coin rim wall
      sctx.fillStyle = scaleHex(hex, 0.66)
      sctx.beginPath()
      sctx.ellipse(cx, cy + edgeH, rx, ry, 0, 0, Math.PI * 2)
      sctx.fill()

      // Raised coin face
      const g = sctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry)
      g.addColorStop(0, mixHex(hex, '#FFFFFF', theme === 'dark' ? 0.28 : 0.22))
      g.addColorStop(0.55, hex)
      g.addColorStop(1, scaleHex(hex, 0.68))
      sctx.fillStyle = g
      sctx.beginPath()
      sctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      sctx.fill()

      // Inner recessed bevel ring
      sctx.strokeStyle = scaleHex(hex, 0.56)
      sctx.lineWidth = 1.6
      sctx.beginPath()
      sctx.ellipse(cx, cy, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2)
      sctx.stroke()
    }
    if (coinSpriteCache.size > 96) coinSpriteCache.clear()
    coinSpriteCache.set(key, sprite)
    return sprite
  }

  const draw = (frame: ColumnFrame, pxPerUnit: number): CanvasImageSource => {
    const safePx = Math.max(0.15, pxPerUnit)
    const win = columnWindow(frame.columnHeight)
    const w = Math.max(1, Math.round(win.w * safePx))
    const h = Math.max(1, Math.round(win.h * safePx))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    if (!ctx) return canvas

    if (frame.theme !== cachedTheme) {
      cachedTheme = frame.theme
      noteCanvas = buildCircleNoteCanvas(frame.theme)
    }

    const pal = CARD_PALETTES[frame.theme]
    const isDark = frame.theme === 'dark'

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.scale(safePx, safePx)

    const cx = COL_WIN_HALF_W
    const footY = win.h - COL_WIN_BELOW_FOOT
    const H = frame.columnHeight
    const rimEllRY = GLASS_OUTER_RADIUS * SIN_PITCH
    const innerEllRY = GLASS_INNER_RADIUS * SIN_PITCH

    const toScreenX = (ux: number) => cx + refractX(ux / GLASS_OUTER_RADIUS)
    const toScreenY = (uy: number, uz = 0) => footY - uy * COS_PITCH + uz * SIN_PITCH

    // 1. Back glass interior clip silhouette
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(cx - GLASS_OUTER_RADIUS, toScreenY(H))
    ctx.ellipse(cx, toScreenY(H), GLASS_OUTER_RADIUS, rimEllRY, 0, Math.PI, 0, false)
    ctx.lineTo(cx + GLASS_OUTER_RADIUS, toScreenY(0))
    ctx.ellipse(cx, toScreenY(0), GLASS_OUTER_RADIUS, rimEllRY, 0, 0, Math.PI, false)
    ctx.closePath()
    ctx.clip()

    // Subtle interior glass tint over transparent background
    ctx.fillStyle = isDark ? 'rgba(28, 30, 31, 0.42)' : 'rgba(218, 219, 216, 0.34)'
    ctx.fillRect(cx - GLASS_OUTER_RADIUS, 0, GLASS_OUTER_RADIUS * 2, win.h)

    // 2. Solid cast glass base (0..34)
    const baseTopY = toScreenY(SOLID_BASE_UNITS)
    const baseGrad = ctx.createLinearGradient(
      cx - GLASS_OUTER_RADIUS,
      0,
      cx + GLASS_OUTER_RADIUS,
      0
    )
    if (isDark) {
      baseGrad.addColorStop(0, 'rgba(65, 68, 68, 0.52)')
      baseGrad.addColorStop(0.2, 'rgba(24, 24, 23, 0.72)')
      baseGrad.addColorStop(0.8, 'rgba(24, 24, 23, 0.72)')
      baseGrad.addColorStop(1, 'rgba(65, 68, 68, 0.52)')
    } else {
      baseGrad.addColorStop(0, 'rgba(145, 146, 142, 0.42)')
      baseGrad.addColorStop(0.2, 'rgba(212, 211, 206, 0.56)')
      baseGrad.addColorStop(0.8, 'rgba(212, 211, 206, 0.56)')
      baseGrad.addColorStop(1, 'rgba(145, 146, 142, 0.42)')
    }
    ctx.fillStyle = baseGrad
    ctx.fillRect(
      cx - GLASS_OUTER_RADIUS,
      baseTopY,
      GLASS_OUTER_RADIUS * 2,
      footY - baseTopY + rimEllRY
    )

    // Inner clip for column contents (radius 94)
    ctx.save()
    ctx.beginPath()
    ctx.rect(
      cx - GLASS_INNER_RADIUS,
      frame.clearLineY !== null ? toScreenY(frame.clearLineY) : 0,
      GLASS_INNER_RADIUS * 2,
      win.h
    )
    ctx.clip()

    // 3. Dark inner core per layer so gaps between front coins stay rich
    for (const core of frame.cores) {
      const topY = toScreenY(core.top)
      const botY = toScreenY(core.bottom)
      const baseHex =
        core.mix === 'notes'
          ? isDark
            ? '#6D6552'
            : '#A69D88'
          : agedMetalHex(frame.theme, core.oxidation, core.isYear, core.alloyTone)
      ctx.fillStyle = mixHex(scaleHex(baseHex, 0.34), pal.ground, 0.6 * core.dim)
      ctx.fillRect(cx - GLASS_INNER_RADIUS, topY, GLASS_INNER_RADIUS * 2, Math.max(0, botY - topY))
    }

    // 4. Sort and paint coins & notes far-to-near (z ascending, then y ascending)
    type DrawItem =
      | { kind: 'coin'; z: number; y: number; idx: number }
      | { kind: 'note'; z: number; y: number; idx: number }

    const items: DrawItem[] = []
    for (let i = 0; i < frame.coins.length; i++) {
      const c = frame.coins[i]!
      if (frame.clearLineY !== null && c.y > frame.clearLineY) continue
      items.push({ kind: 'coin', z: c.z, y: c.y, idx: i })
    }
    for (let i = 0; i < frame.notes.length; i++) {
      const nt = frame.notes[i]!
      if (frame.clearLineY !== null && nt.y > frame.clearLineY) continue
      items.push({ kind: 'note', z: nt.z, y: nt.y, idx: i })
    }
    items.sort((a, b) => a.z - b.z || a.y - b.y)

    for (const item of items) {
      if (item.kind === 'coin') {
        const c = frame.coins[item.idx]!
        const sx = toScreenX(c.x)
        const sy = toScreenY(c.y, c.z)
        const qOx = Math.round(c.oxidation * 3) / 3
        const rawHex = agedMetalHex(frame.theme, qOx, c.isYear, c.alloyTone)
        const finalHex = c.dim > 0.01 ? mixHex(rawHex, pal.ground, 0.6 * c.dim) : rawHex
        const facing = Math.abs(c.nz)
        const tiltBin = Math.max(0, Math.min(11, Math.round(facing * 11)))
        const sprite = getCoinSprite(frame.theme, finalHex, tiltBin)
        const d = POUR_COIN_RADIUS * 2.15 * c.scale
        const rot = Math.atan2(c.nx, c.ny)
        ctx.save()
        ctx.translate(sx, sy)
        ctx.rotate(rot)
        ctx.drawImage(sprite, -d * 0.5, -d * 0.5, d, d)
        ctx.restore()
      } else {
        const nt = frame.notes[item.idx]!
        const sx = toScreenX(nt.x)
        const sy = toScreenY(nt.y, nt.z)
        const nw = 152 * nt.scale
        const nh = 16 * (0.65 + nt.bend * 1.1) * nt.scale
        ctx.save()
        ctx.translate(sx, sy)
        ctx.rotate(nt.roll * 0.85)
        ctx.globalAlpha = nt.dim > 0.01 ? 1 - 0.55 * nt.dim : 1
        ctx.drawImage(noteCanvas, -nw * 0.5, -nh * 0.5, nw, nh)
        // Subtle shadow line under each paper sheet
        ctx.fillStyle = 'rgba(16, 15, 13, 0.28)'
        ctx.fillRect(-nw * 0.5, nh * 0.5 - 1.5, nw, 2)
        ctx.restore()
      }
    }

    // 5. Brushed-brass engraved year discs
    for (const disc of frame.discs) {
      if (disc.alpha <= 0.01) continue
      if (frame.clearLineY !== null && disc.y > frame.clearLineY) continue
      const discTopY = toScreenY(disc.y + 22)
      const discBotY = toScreenY(disc.y)
      const discH = discBotY - discTopY
      const strip = getDiscCanvas(disc.label, frame.theme)

      ctx.save()
      ctx.globalAlpha = disc.alpha
      // Draw front center 50% of cylindrical strip across the inner width
      ctx.drawImage(
        strip,
        strip.width * 0.25,
        0,
        strip.width * 0.5,
        strip.height,
        cx - GLASS_INNER_RADIUS,
        discTopY,
        GLASS_INNER_RADIUS * 2,
        discH
      )
      // Cylindrical wrap lighting overlay on brass band
      const wrapGrad = ctx.createLinearGradient(
        cx - GLASS_INNER_RADIUS,
        0,
        cx + GLASS_INNER_RADIUS,
        0
      )
      wrapGrad.addColorStop(0, 'rgba(12, 9, 4, 0.55)')
      wrapGrad.addColorStop(0.22, 'rgba(255, 245, 210, 0.14)')
      wrapGrad.addColorStop(0.52, 'rgba(0, 0, 0, 0)')
      wrapGrad.addColorStop(0.84, 'rgba(255, 242, 198, 0.10)')
      wrapGrad.addColorStop(1, 'rgba(12, 9, 4, 0.58)')
      ctx.fillStyle = wrapGrad
      ctx.fillRect(cx - GLASS_INNER_RADIUS, discTopY, GLASS_INNER_RADIUS * 2, discH)

      if (disc.dim > 0.01) {
        ctx.fillStyle = pal.ground
        ctx.globalAlpha = disc.alpha * 0.6 * disc.dim
        ctx.fillRect(cx - GLASS_INNER_RADIUS, discTopY, GLASS_INNER_RADIUS * 2, discH)
      }
      ctx.restore()
    }

    ctx.restore() // end inner contents clip

    // 6. Optical borosilicate glass wall shading, Fresnel edges, softbox strips & crescent caustic
    const wallGrad = ctx.createLinearGradient(
      cx - GLASS_OUTER_RADIUS,
      0,
      cx + GLASS_OUTER_RADIUS,
      0
    )
    if (isDark) {
      wallGrad.addColorStop(0, 'rgba(220, 226, 224, 0.42)')
      wallGrad.addColorStop(0.055, 'rgba(16, 15, 13, 0.42)')
      wallGrad.addColorStop(0.14, 'rgba(242, 244, 240, 0.24)')
      wallGrad.addColorStop(0.21, 'rgba(242, 244, 240, 0)')
      wallGrad.addColorStop(0.82, 'rgba(242, 244, 240, 0)')
      wallGrad.addColorStop(0.9, 'rgba(242, 244, 240, 0.18)')
      wallGrad.addColorStop(0.945, 'rgba(16, 15, 13, 0.42)')
      wallGrad.addColorStop(1, 'rgba(220, 226, 224, 0.40)')
    } else {
      wallGrad.addColorStop(0, 'rgba(105, 108, 104, 0.46)')
      wallGrad.addColorStop(0.055, 'rgba(255, 255, 255, 0.45)')
      wallGrad.addColorStop(0.14, 'rgba(255, 255, 255, 0.34)')
      wallGrad.addColorStop(0.21, 'rgba(255, 255, 255, 0)')
      wallGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0)')
      wallGrad.addColorStop(0.9, 'rgba(255, 255, 255, 0.28)')
      wallGrad.addColorStop(0.945, 'rgba(255, 255, 255, 0.40)')
      wallGrad.addColorStop(1, 'rgba(105, 108, 104, 0.46)')
    }
    ctx.fillStyle = wallGrad
    ctx.fillRect(cx - GLASS_OUTER_RADIUS, toScreenY(H) - rimEllRY, GLASS_OUTER_RADIUS * 2, win.h)

    // Animated specular sweep across glass front
    if (frame.sweep !== null && frame.sweep >= 0 && frame.sweep <= 1) {
      const sx = cx + (-115 + frame.sweep * 230)
      const sg = ctx.createLinearGradient(sx - 28, 0, sx + 28, 0)
      sg.addColorStop(0, 'rgba(255, 255, 255, 0)')
      sg.addColorStop(0.5, isDark ? 'rgba(245, 246, 242, 0.24)' : 'rgba(255, 255, 255, 0.36)')
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = sg
      ctx.fillRect(sx - 28, toScreenY(H), 56, footY - toScreenY(H))
    }

    // Thin bright crescent caustic inside solid glass foot
    ctx.strokeStyle = isDark ? 'rgba(220, 218, 206, 0.28)' : 'rgba(255, 255, 250, 0.55)'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.ellipse(
      cx,
      footY - 4,
      GLASS_INNER_RADIUS * 0.84,
      innerEllRY * 0.72,
      0,
      0.14 * Math.PI,
      0.86 * Math.PI
    )
    ctx.stroke()

    ctx.restore() // end glass silhouette clip

    // 7. Crisp top rim bead ellipse
    ctx.strokeStyle = isDark ? 'rgba(218, 222, 218, 0.42)' : 'rgba(115, 118, 112, 0.42)'
    ctx.lineWidth = 2.6
    ctx.beginPath()
    ctx.ellipse(cx, toScreenY(H), GLASS_OUTER_RADIUS - 1.2, rimEllRY, 0, 0, Math.PI * 2)
    ctx.stroke()

    // 8. Optional outer brass goal target ring
    if (frame.goalRingY !== null && frame.goalRingAlpha > 0.01) {
      const ry = toScreenY(frame.goalRingY)
      ctx.save()
      ctx.globalAlpha = frame.goalRingAlpha
      ctx.strokeStyle = isDark ? '#CDA85F' : '#B3801F'
      ctx.lineWidth = 4.2
      ctx.beginPath()
      ctx.ellipse(
        cx,
        ry,
        GLASS_OUTER_RADIUS + 4,
        (GLASS_OUTER_RADIUS + 4) * SIN_PITCH,
        0,
        0,
        Math.PI
      )
      ctx.stroke()
      ctx.restore()
    }

    ctx.restore()
    return canvas
  }

  return {
    kind: 'flat',
    draw,
    dispose() {
      discCache.clear()
      coinSpriteCache.clear()
    },
  }
}
