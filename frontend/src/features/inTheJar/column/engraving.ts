import { DISC_HEIGHT_UNITS, GLASS_INNER_RADIUS } from '../model'
import type { ThemePolarity } from '../../whereItWent/model'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

/**
 * Paint a brushed-brass wrap strip for one year or bucket disc (`2048 x 128`), with the label
 * engraved cleanly at the front centre (`u = 0.5`) and aspect-compensated for the cylinder's
 * unwrapped `2*pi*R / H` ratio so digits keep exact undistorted Jost proportions.
 */
export function buildDiscEngravingCanvas(label: string, theme: ThemePolarity): HTMLCanvasElement {
  const w = 2048
  const h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  // Base satin machined brass tone (Patina Brass)
  const brassTop = theme === 'dark' ? '#E4C883' : '#D9B15E'
  const brassMid = theme === 'dark' ? '#BD9A50' : '#B48836'
  const brassLo = theme === 'dark' ? '#7E6126' : '#78541A'

  const vGrad = ctx.createLinearGradient(0, 0, 0, h)
  vGrad.addColorStop(0, brassTop)
  vGrad.addColorStop(0.12, brassMid)
  vGrad.addColorStop(0.84, brassMid)
  vGrad.addColorStop(1, brassLo)
  ctx.fillStyle = vGrad
  ctx.fillRect(0, 0, w, h)

  // Fine circumferential lathe brush lines
  for (let y = 2; y < h - 2; y += 2) {
    const shade = ((y * 17) % 11) / 11
    ctx.fillStyle =
      shade > 0.55
        ? `rgba(255, 244, 204, ${(shade - 0.5) * 0.18})`
        : `rgba(48, 34, 10, ${(0.55 - shade) * 0.14})`
    ctx.fillRect(0, y, w, 1)
  }

  // Crisp top and bottom machined bevel edges
  ctx.fillStyle = 'rgba(255, 248, 220, 0.48)'
  ctx.fillRect(0, 3, w, 3)
  ctx.fillStyle = 'rgba(30, 20, 6, 0.52)'
  ctx.fillRect(0, h - 6, w, 3)

  // Engraved label centered on front face (u = 0.5) with exact 3D cylindrical aspect compensation
  const clean = label.trim()
  if (clean) {
    const cylRadius = GLASS_INNER_RADIUS - 0.5
    const cylAspect = (2 * Math.PI * cylRadius) / DISC_HEIGHT_UNITS // ~26.70
    const texAspect = w / h // 16.0
    const scaleX = texAspect / cylAspect // ~0.599 -> 1.000 true proportion on 3D cylinder

    // Front visible angular span (~64 deg = 0.178 of circumference -> ~364 px wide in canvas space)
    const maxCanvasW = w * 0.18
    const maxUnscaledW = maxCanvasW / scaleX
    let fontSize = 84
    ctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
    while (fontSize > 48 && ctx.measureText(clean).width > maxUnscaledW) {
      fontSize -= 3
      ctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const cx = w * 0.5
    const cy = h * 0.52

    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(scaleX, 1)

    // Warm sunlit lower edge catchlight along the struck groove
    ctx.fillStyle = theme === 'dark' ? 'rgba(255, 240, 192, 0.82)' : 'rgba(255, 246, 210, 0.85)'
    ctx.fillText(clean, 0, 2.5)

    // Crisp deep struck dark engraving
    ctx.fillStyle = theme === 'dark' ? '#1E1508' : '#231808'
    ctx.fillText(clean, 0, 0)
    ctx.restore()
  }

  return canvas
}
