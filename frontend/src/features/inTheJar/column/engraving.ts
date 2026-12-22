import { boxBlur2D } from '../../publicCards/mint/boxBlur'
import { DISC_HEIGHT_UNITS, GLASS_INNER_RADIUS } from '../model'
import type { ThemePolarity } from '../../whereItWent/model'

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'

const TEX_W = 2048
const TEX_H = 128

function drawEngravedTextMask(
  ctx: CanvasRenderingContext2D,
  label: string,
  fillStyle: string,
  offsetY = 0
): void {
  const clean = label.trim()
  if (!clean) return
  const cylRadius = GLASS_INNER_RADIUS - 0.5
  const cylAspect = (2 * Math.PI * cylRadius) / DISC_HEIGHT_UNITS // ~26.70
  const texAspect = TEX_W / TEX_H // 16.0
  const scaleX = texAspect / cylAspect // ~0.599 -> exact 1.000 proportion on cylinder

  const maxCanvasW = TEX_W * 0.18
  const maxUnscaledW = maxCanvasW / scaleX
  let fontSize = 84
  ctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
  while (fontSize > 48 && ctx.measureText(clean).width > maxUnscaledW) {
    fontSize -= 3
    ctx.font = `600 ${fontSize}px ${DISPLAY_FONT}`
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.save()
  ctx.translate(TEX_W * 0.5, TEX_H * 0.52 + offsetY)
  ctx.scale(scaleX, 1)
  ctx.fillStyle = fillStyle
  ctx.fillText(clean, 0, 0)
  ctx.restore()
}

/**
 * Paint a brushed-brass wrap strip for one year or bucket disc (`2048 x 128`), with the label
 * engraved cleanly at the front centre (`u = 0.5`) and aspect-compensated for the cylinder's
 * unwrapped `2*pi*R / H` ratio so digits keep exact undistorted Jost proportions.
 * Used by the 2D flat fallback renderer.
 */
export function buildDiscEngravingCanvas(label: string, theme: ThemePolarity): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const brassTop = theme === 'dark' ? '#E4C883' : '#D9B15E'
  const brassMid = theme === 'dark' ? '#BD9A50' : '#B48836'
  const brassLo = theme === 'dark' ? '#7E6126' : '#78541A'

  const vGrad = ctx.createLinearGradient(0, 0, 0, TEX_H)
  vGrad.addColorStop(0, brassTop)
  vGrad.addColorStop(0.12, brassMid)
  vGrad.addColorStop(0.84, brassMid)
  vGrad.addColorStop(1, brassLo)
  ctx.fillStyle = vGrad
  ctx.fillRect(0, 0, TEX_W, TEX_H)

  for (let y = 2; y < TEX_H - 2; y += 2) {
    const shade = ((y * 17) % 11) / 11
    ctx.fillStyle =
      shade > 0.55
        ? `rgba(255, 244, 204, ${(shade - 0.5) * 0.18})`
        : `rgba(48, 34, 10, ${(0.55 - shade) * 0.14})`
    ctx.fillRect(0, y, TEX_W, 1)
  }

  ctx.fillStyle = 'rgba(255, 248, 220, 0.48)'
  ctx.fillRect(0, 3, TEX_W, 3)
  ctx.fillStyle = 'rgba(30, 20, 6, 0.52)'
  ctx.fillRect(0, TEX_H - 6, TEX_W, 3)

  drawEngravedTextMask(
    ctx,
    label,
    theme === 'dark' ? 'rgba(255, 240, 192, 0.82)' : 'rgba(255, 246, 210, 0.85)',
    2.5
  )
  drawEngravedTextMask(ctx, label, theme === 'dark' ? '#1E1508' : '#231808', 0)

  return canvas
}

export interface DiscPbrCanvases {
  albedoCanvas: HTMLCanvasElement
  normalCanvas: HTMLCanvasElement
  roughnessCanvas: HTMLCanvasElement
}

/**
 * Build physically based turned-brass textures (`albedo`, Sobel tangent-space `normal`, and
 * `roughness`) for Three.js `MeshPhysicalMaterial` with `anisotropy: 0.6`.
 * The outer band stays bright brushed brass (tinted by linear brass F0 in the material) while the
 * engraved year numeral is cut cleanly in with a real beveled normal groove and dark matte fill.
 */
export function buildDiscEngravingTextures(label: string, _theme: ThemePolarity): DiscPbrCanvases {
  // 1. High-resolution height mask of the incised engraving (white = raised brass, black = cut groove)
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = TEX_W
  maskCanvas.height = TEX_H
  const mctx = maskCanvas.getContext('2d')

  // 2. Albedo (sRGB): neutral bright brass multiplier so material color carries linear brass F0,
  // with crisp lathe grain and deep dark enamel fill inside the cut groove.
  const albedoCanvas = document.createElement('canvas')
  albedoCanvas.width = TEX_W
  albedoCanvas.height = TEX_H
  const actx = albedoCanvas.getContext('2d')

  // 3. Roughness (linear data): polished turned brass (~0.22..0.28) vs matte dark groove (0.90)
  const roughnessCanvas = document.createElement('canvas')
  roughnessCanvas.width = TEX_W
  roughnessCanvas.height = TEX_H
  const rctx = roughnessCanvas.getContext('2d')

  // 4. Sobel tangent-space normal map from turned lathe micro-grooves + blurred engraving bevel
  const normalCanvas = document.createElement('canvas')
  normalCanvas.width = TEX_W
  normalCanvas.height = TEX_H
  const nctx = normalCanvas.getContext('2d')

  if (!mctx || !actx || !rctx || !nctx) {
    return { albedoCanvas, normalCanvas, roughnessCanvas }
  }

  // Paint raised surface height (1.0 = flat brass, 0.0 = bottom of engraved V-cut)
  mctx.fillStyle = '#FFFFFF'
  mctx.fillRect(0, 0, TEX_W, TEX_H)
  drawEngravedTextMask(mctx, label, '#000000', 0)

  // Safari-safe pure-JS 2D box blur over the center engraving band for crisp V-cut bevel slope
  const textX0 = Math.floor(TEX_W * 0.34)
  const textX1 = Math.ceil(TEX_W * 0.66)
  const bandW = textX1 - textX0 + 1
  const rawMask = mctx.getImageData(textX0, 0, bandW, TEX_H).data
  const bandBuf = new Float32Array(bandW * TEX_H)
  for (let i = 0; i < bandW * TEX_H; i++) {
    bandBuf[i] = (rawMask[i * 4] ?? 255) / 255
  }
  const softBand = boxBlur2D(bandBuf, bandW, TEX_H, 2)
  // Re-sharpen cut trough core so bottom of engraved numeral stays crisp while walls slope
  for (let i = 0; i < bandW * TEX_H; i++) {
    softBand[i] = Math.min(softBand[i]!, bandBuf[i]!)
  }

  // Paint turned brass albedo with ultra-fine brushed micro-grain (zero visible scan-line banding)
  actx.fillStyle = '#F6F2E8'
  actx.fillRect(0, 0, TEX_W, TEX_H)
  for (let y = 0; y < TEX_H; y++) {
    const h = (((y * 2654435761) >>> 0) % 1000) / 1000 - 0.5
    const alpha = Math.abs(h) * 0.035
    actx.fillStyle = h > 0 ? `rgba(255, 250, 232, ${alpha})` : `rgba(40, 28, 12, ${alpha})`
    actx.fillRect(0, y, TEX_W, 1)
  }
  // Crisp dark fill inside the struck engraving channel
  drawEngravedTextMask(actx, label, '#120C04', 0)

  // Paint roughness map (values in [0..255]: ~58..68 on turned brass, 232 inside groove)
  rctx.fillStyle = 'rgb(62, 62, 62)'
  rctx.fillRect(0, 0, TEX_W, TEX_H)
  for (let y = 0; y < TEX_H; y++) {
    const h = (((y * 1597334677) >>> 0) % 1000) / 1000
    const v = Math.round(58 + h * 10)
    rctx.fillStyle = `rgb(${v}, ${v}, ${v})`
    rctx.fillRect(0, y, TEX_W, 1)
  }
  drawEngravedTextMask(rctx, label, 'rgb(232, 232, 232)', 0)

  // Compute Sobel tangent-space normal map combining subtle brushed turnings + engraved bevel walls
  const normImg = nctx.createImageData(TEX_W, TEX_H)
  const out = normImg.data
  const heightAt = (x: number, y: number): number => {
    const cy = Math.max(0, Math.min(TEX_H - 1, y))
    const lx = Math.max(0, Math.min(bandW - 1, x - textX0))
    return softBand[cy * bandW + lx] ?? 1.0
  }

  const strength = 2.6

  for (let y = 0; y < TEX_H; y++) {
    const hNoise = ((((y * 2246822519) >>> 0) % 1000) / 1000 - 0.5) * 0.016
    const invLenFlat = 1 / Math.hypot(hNoise, 1)
    const flatG = Math.max(0, Math.min(255, Math.round((-hNoise * invLenFlat * 0.5 + 0.5) * 255)))
    const flatB = Math.max(0, Math.min(255, Math.round((invLenFlat * 0.5 + 0.5) * 255)))

    for (let x = 0; x < TEX_W; x++) {
      const idx = (y * TEX_W + x) * 4
      if (x < textX0 || x > textX1) {
        out[idx] = 128
        out[idx + 1] = flatG
        out[idx + 2] = flatB
        out[idx + 3] = 255
        continue
      }
      const tl = heightAt(x - 1, y - 1)
      const tc = heightAt(x, y - 1)
      const tr = heightAt(x + 1, y - 1)
      const ml = heightAt(x - 1, y)
      const mr = heightAt(x + 1, y)
      const bl = heightAt(x - 1, y + 1)
      const bc = heightAt(x, y + 1)
      const br = heightAt(x + 1, y + 1)

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength
      const nx = -dx
      const ny = dy
      const nz = 1.0
      const len = Math.hypot(nx, ny, nz) || 1
      out[idx] = Math.max(0, Math.min(255, Math.round(((nx / len) * 0.5 + 0.5) * 255)))
      out[idx + 1] = Math.max(0, Math.min(255, Math.round(((ny / len) * 0.5 + 0.5) * 255)))
      out[idx + 2] = Math.max(0, Math.min(255, Math.round(((nz / len) * 0.5 + 0.5) * 255)))
      out[idx + 3] = 255
    }
  }
  nctx.putImageData(normImg, 0, 0)

  return { albedoCanvas, normalCanvas, roughnessCanvas }
}
