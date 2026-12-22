import type { ThemePolarity } from '../../whereItWent/model'

/**
 * Procedural bespoke cotton-rag Circle note artwork (`688 x 320`, exact 2.15:1 aspect matching
 * the `168 x 78` 3D note geometry with zero aspect stretch).
 * Legal invariant: zero text drawing calls, zero currency symbols, figures, stars, flags, bridges,
 * maps, or portraits. Pure geometric three-ring rosette and rich Patina emerald-verdigris intaglio
 * border bands extending close to the deckle edges so curled bills in the jar clearly read as
 * green-inked archival notes rather than blank paper.
 */
export function buildCircleNoteCanvas(theme: ThemePolarity): HTMLCanvasElement {
  const w = 688
  const h = 320
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const paper = theme === 'dark' ? '#D6D2C0' : '#E7E3D2'
  const paperSage = theme === 'dark' ? '#BCCBB9' : '#CDD9C8'
  const inkDeep = '#144435'
  const inkMid = '#1E5B48'
  const inkTint = 'rgba(26, 86, 67, 0.34)'
  const inkSoft = 'rgba(20, 68, 53, 0.62)'

  // Warm archival cotton-sage paper ground
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, w, h)

  // Rich emerald-sage tinted border margins right out to the deckle edges (visible on curled sides!)
  const borderW = 36
  ctx.fillStyle = paperSage
  ctx.fillRect(0, 0, w, borderW)
  ctx.fillRect(0, h - borderW, w, borderW)
  ctx.fillRect(0, 0, borderW + 18, h)
  ctx.fillRect(w - (borderW + 18), 0, borderW + 18, h)

  // Subtle green intaglio tint across left and right end panels
  ctx.fillStyle = 'rgba(28, 92, 72, 0.16)'
  ctx.fillRect(8, 8, 148, h - 16)
  ctx.fillRect(w - 156, 8, 148, h - 16)

  // Deterministic cotton rag fibres (short soft strokes, no text)
  let seed = 0x31415926
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.lineWidth = 1.1
  for (let i = 0; i < 480; i++) {
    const x = rand() * w
    const y = rand() * h
    const len = 4 + rand() * 10
    const ang = rand() * Math.PI * 2
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(26, 86, 67, 0.13)' : 'rgba(116, 108, 86, 0.10)'
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
    ctx.stroke()
  }

  // Bold emerald intaglio outer frame band right near the deckle edge (6px..32px)
  ctx.fillStyle = inkMid
  ctx.fillRect(4, 4, w - 8, 10)
  ctx.fillRect(4, h - 14, w - 8, 10)
  ctx.fillRect(4, 4, 10, h - 8)
  ctx.fillRect(w - 14, 4, 10, h - 8)

  // Inner engraved hairline frames
  const drawBorder = (inset: number, lw: number, style: string) => {
    ctx.strokeStyle = style
    ctx.lineWidth = lw
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
  }
  drawBorder(19, 3.6, inkDeep)
  drawBorder(28, 2.0, inkSoft)
  drawBorder(35, 1.2, inkTint)

  // Scalloped circular intaglio beading running all along top, bottom, left, and right edges
  ctx.fillStyle = inkDeep
  for (let x = 28; x <= w - 28; x += 18) {
    ctx.beginPath()
    ctx.arc(x, 24, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, h - 24, 3.2, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let y = 32; y <= h - 32; y += 18) {
    ctx.beginPath()
    ctx.arc(24, y, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(w - 24, y, 3.2, 0, Math.PI * 2)
    ctx.fill()
  }

  // Bold engraved corner concentric-circle medallions (pure circles, zero numerals or letters)
  const corners: Array<[number, number]> = [
    [68, 62],
    [w - 68, 62],
    [68, h - 62],
    [w - 68, h - 62],
  ]
  for (const [cx, cy] of corners) {
    ctx.fillStyle = 'rgba(20, 68, 53, 0.24)'
    ctx.beginPath()
    ctx.arc(cx, cy, 28, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = inkDeep
    ctx.lineWidth = 3.2
    ctx.beginPath()
    ctx.arc(cx, cy, 24, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = inkMid
    ctx.lineWidth = 2.0
    ctx.beginPath()
    ctx.arc(cx, cy, 15, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = inkDeep
    ctx.beginPath()
    ctx.arc(cx, cy, 6.0, 0, Math.PI * 2)
    ctx.fill()
  }

  // Bold emerald guilloche wave bands across full width + outer flanks
  for (let band = -4; band <= 4; band++) {
    const baseY = h * 0.5 + band * 26
    ctx.strokeStyle = Math.abs(band) >= 3 ? inkSoft : inkTint
    ctx.lineWidth = Math.abs(band) >= 3 ? 2.6 : 1.8
    ctx.beginPath()
    for (let x = 34; x <= w - 34; x += 6) {
      const y = baseY + Math.sin(x * 0.055 + band * 0.9) * 8.5
      if (x === 34) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // Side vertical geometric rosette pillars on left & right flanks (read crisply along glass curve!)
  for (const fx of [98, w - 98]) {
    ctx.strokeStyle = inkMid
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.arc(fx, h * 0.5, 36, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = inkDeep
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(fx, h * 0.5, 22, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Central Token Circles three-ring rosette (pure spirograph geometry)
  const cx = w * 0.5
  const cy = h * 0.5
  ctx.fillStyle = 'rgba(24, 80, 62, 0.14)'
  ctx.beginPath()
  ctx.arc(cx, cy, 88, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = inkSoft
  ctx.lineWidth = 1.8
  ctx.beginPath()
  for (let i = 0; i <= 360; i++) {
    const t = (i / 360) * Math.PI * 2
    const r = 82 + 11 * Math.cos(12 * t)
    const px = cx + Math.cos(t) * r
    const py = cy + Math.sin(t) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.stroke()

  // Three signature concentric rings + satellite dot
  const ringRadii = [64, 44, 24]
  for (const r of ringRadii) {
    ctx.strokeStyle = inkDeep
    ctx.lineWidth = r === 64 ? 4.2 : 2.8
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = inkDeep
  ctx.beginPath()
  ctx.arc(cx, cy, 8.5, 0, Math.PI * 2)
  ctx.fill()

  // Signature warm copper orbital accent dot on outer ring
  const dotA = -Math.PI * 0.25
  ctx.fillStyle = '#B0683A'
  ctx.beginPath()
  ctx.arc(cx + Math.cos(dotA) * 64, cy + Math.sin(dotA) * 64, 6.5, 0, Math.PI * 2)
  ctx.fill()

  return canvas
}
