import type { ThemePolarity } from '../../whereItWent/model'

/**
 * Procedural bespoke cotton-rag Circle note artwork.
 * Legal invariant: zero text drawing calls, zero currency symbols, figures, stars, flags, bridges,
 * maps, or portraits. Pure geometric three-ring rosette and fine border print in Patina verdigris
 * ink (#2E5A4D) on warm cream cotton paper.
 */
export function buildCircleNoteCanvas(theme: ThemePolarity): HTMLCanvasElement {
  const w = 512
  const h = 340
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const paper = theme === 'dark' ? '#EADFC7' : '#F3EAD6'
  const paperEdge = theme === 'dark' ? '#D6C7A8' : '#E2D6BD'
  const ink = '#2E5A4D'
  const inkSoft = 'rgba(46, 90, 77, 0.42)'
  const inkFaint = 'rgba(46, 90, 77, 0.16)'

  // Warm cotton paper ground
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, w, h)

  // Subtle paper deckle vignette at edges
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.25, w * 0.5, h * 0.5, w * 0.62)
  grad.addColorStop(0, 'rgba(255, 252, 244, 0.16)')
  grad.addColorStop(1, paperEdge)
  ctx.globalAlpha = 0.45
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  ctx.globalAlpha = 1

  // Deterministic cotton rag fibres (short soft strokes, no text)
  let seed = 0x31415926
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.lineWidth = 1
  for (let i = 0; i < 420; i++) {
    const x = rand() * w
    const y = rand() * h
    const len = 3 + rand() * 8
    const ang = rand() * Math.PI * 2
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(46, 90, 77, 0.08)' : 'rgba(130, 112, 84, 0.11)'
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  // Fine double-hairline engraved border with chamfered corner arcs
  const drawBorder = (inset: number, lw: number, style: string) => {
    ctx.strokeStyle = style
    ctx.lineWidth = lw
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
  }
  drawBorder(16, 3.0, ink)
  drawBorder(24, 1.4, inkSoft)
  drawBorder(30, 0.9, inkFaint)

  // Engraved corner medallions (pure concentric circles)
  const corners: Array<[number, number]> = [
    [54, 54],
    [w - 54, 54],
    [54, h - 54],
    [w - 54, h - 54],
  ]
  for (const [cx, cy] of corners) {
    ctx.strokeStyle = ink
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cx, cy, 16, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = inkSoft
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(cx, cy, 10, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = ink
    ctx.beginPath()
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2)
    ctx.fill()
  }

  // Guilloche wave bands across left and right flanks
  ctx.strokeStyle = inkFaint
  ctx.lineWidth = 1.2
  for (let band = -2; band <= 2; band++) {
    const baseY = h * 0.5 + band * 26
    ctx.beginPath()
    for (let x = 36; x <= w - 36; x += 6) {
      const y = baseY + Math.sin(x * 0.065 + band * 0.9) * 7
      if (x === 36) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // Central Token Circles three-ring rosette (pure spirograph geometry)
  const cx = w * 0.5
  const cy = h * 0.5
  ctx.strokeStyle = inkSoft
  ctx.lineWidth = 1.1
  ctx.beginPath()
  for (let i = 0; i <= 360; i++) {
    const t = (i / 360) * Math.PI * 2
    const r = 74 + 10 * Math.cos(12 * t)
    const px = cx + Math.cos(t) * r
    const py = cy + Math.sin(t) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.stroke()

  // Three signature concentric rings + satellite dot
  const ringRadii = [58, 40, 22]
  for (const r of ringRadii) {
    ctx.strokeStyle = ink
    ctx.lineWidth = r === 58 ? 3.2 : 2.2
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.arc(cx, cy, 7.5, 0, Math.PI * 2)
  ctx.fill()

  // Signature orbital accent dot on outer ring
  const dotA = -Math.PI * 0.25
  ctx.fillStyle = '#B0683A'
  ctx.beginPath()
  ctx.arc(cx + Math.cos(dotA) * 58, cy + Math.sin(dotA) * 58, 6, 0, Math.PI * 2)
  ctx.fill()

  return canvas
}
