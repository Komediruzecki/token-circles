import { drawTokenFace } from '../../whereItWent/faces'
import { RUN_LOOKS } from '../../whereItWent/run/looks'
import { CARD_PALETTES, METAL_KEPT, mixHex, rgbTupleToHex, scaleHex } from '../../whereItWent/tones'
import { CARD_LOOKS } from '../cardLooks'
import { rgba } from '../paintSurface'
import { ALLOY_F0, COPPER_F0 } from './alloys'
import type { ThemeId } from '../../../core/themes'
import type { TokenFaceSpec } from '../../whereItWent/faces'
import type { Metal } from '../../whereItWent/tones'

function linearToSrgbByte(c: number): number {
  const clamped = Math.max(0, Math.min(1, c))
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
  return Math.round(s * 255)
}

function f0ToHex(f0: readonly [number, number, number], gain = 1.0): string {
  return rgbTupleToHex(
    linearToSrgbByte(f0[0] * gain),
    linearToSrgbByte(f0[1] * gain),
    linearToSrgbByte(f0[2] * gain)
  )
}

export interface MintChipStops {
  /** Specular hot reflection top-left. */
  spec: string
  /** Lit mid-metal. */
  mid: string
  /** Deep shadowed metal bottom-right. */
  deep: string
  /** Raised rim outer bright catchlight (bare copper on Verdigris). */
  rimLit: string
  /** Raised rim outer shadow. */
  rimShade: string
  /** Recessed inner field shadow ring. */
  cavity: string
  /** Relief icon ink / contrast. */
  iconDark: string
  /** Relief icon catchlight edge. */
  iconLit: string
}

/**
 * Derive realistic metallic gradient stops directly from the shared linear F0 alloys in `alloys.ts`
 * so list chips, phone key coins, builder tiles, and 3D coins share one unmistakable metal palette.
 */
export function mintChipStops(metal: Metal, theme: ThemeId): MintChipStops {
  const isLight = theme === 'light'
  const pal = CARD_PALETTES[theme]

  if (metal === METAL_KEPT) {
    // Per-look oxide crust across the recessed field with matching bare rim alloy
    const look = RUN_LOOKS[theme]
    const rimLit = f0ToHex(look.keptF0, isLight ? 1.02 : 1.12)
    const rimShade = f0ToHex(look.keptF0, isLight ? 0.36 : 0.28)
    const crustHi = f0ToHex(look.crustB, isLight ? 1.12 : 1.04)
    const crustMid = f0ToHex(look.crustB, isLight ? 0.72 : 0.76)
    const crustLo = f0ToHex(look.crustA, isLight ? 0.58 : 0.54)
    return {
      spec: mixHex(crustHi, '#FFFFFF', isLight ? 0.22 : 0.14),
      mid: crustMid,
      deep: crustLo,
      rimLit,
      rimShade,
      cavity: f0ToHex(look.crustA, 0.32),
      iconDark: f0ToHex(look.crustA, 0.22),
      iconLit: mixHex(crustHi, '#FFFFFF', 0.3),
    }
  }

  if (metal === 11) {
    const base = pal.metals[11]
    return {
      spec: mixHex(base, '#FFFFFF', isLight ? 0.35 : 0.14),
      mid: base,
      deep: scaleHex(base, isLight ? 0.72 : 0.52),
      rimLit: mixHex(base, '#FFFFFF', isLight ? 0.55 : 0.24),
      rimShade: scaleHex(base, isLight ? 0.62 : 0.4),
      cavity: scaleHex(base, 0.45),
      iconDark: pal.inks[11],
      iconLit: mixHex(base, '#FFFFFF', 0.3),
    }
  }

  const f0 = ALLOY_F0[metal] ?? COPPER_F0
  const gain = isLight ? 0.88 : 0.96
  const spec = mixHex(f0ToHex(f0, gain * 1.32), '#FFF8EE', isLight ? 0.28 : 0.34)
  const mid = f0ToHex(f0, gain * 0.72)
  const deep = f0ToHex(f0, gain * 0.24)
  const rimLit = mixHex(f0ToHex(f0, gain * 1.4), '#FFFFFF', 0.42)
  const rimShade = f0ToHex(f0, gain * 0.18)
  const cavity = f0ToHex(f0, gain * 0.14)

  // Deep engraved icon contrast + warm burnished rim highlight
  const isVeryDark = metal === 4 || metal === 8
  return {
    spec,
    mid,
    deep,
    rimLit,
    rimShade,
    cavity,
    iconDark: isVeryDark ? '#121315' : f0ToHex(f0, gain * 0.16),
    iconLit: mixHex(spec, '#FFFFFF', isVeryDark ? 0.35 : 0.22),
  }
}

function capHexBelow(hex: string, ceilingHex: string): string {
  const a = Number.parseInt(hex.slice(1), 16)
  const b = Number.parseInt(ceilingHex.slice(1), 16)
  const r = Math.min(a >> 16, Math.round((b >> 16) * 0.94))
  const g = Math.min((a >> 8) & 255, Math.round(((b >> 8) & 255) * 0.94))
  const bl = Math.min(a & 255, Math.round((b & 255) * 0.94))
  return rgbTupleToHex(r, g, bl)
}

/**
 * Paint one struck PBR-styled miniature metal coin chip onto a 2D canvas.
 * Used by landscape breakdown rows, portrait two-column key, and the 2D flat fallback.
 */
export function paintMintChip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  metal: Metal,
  theme: ThemeId,
  face?: TokenFaceSpec,
  dim = 0,
  surface: 'card' | 'page' = 'card'
): void {
  const s = mintChipStops(metal, theme)
  const clampedDim = Math.max(0, Math.min(1, dim))
  const rawTarget = surface === 'page' ? CARD_LOOKS[theme].ground : CARD_LOOKS[theme].card
  const dimTarget = theme === 'light' && surface === 'page' ? scaleHex(rawTarget, 0.8) : rawTarget
  const dimAmt = clampedDim * (theme === 'light' ? 0.48 : 0.72)
  const applyDim = (hex: string) => {
    if (dimAmt <= 0.001) return hex
    const base = theme === 'light' ? capHexBelow(hex, dimTarget) : hex
    return mixHex(base, dimTarget, dimAmt)
  }

  const spec = applyDim(s.spec)
  const mid = applyDim(s.mid)
  const deep = applyDim(s.deep)
  const rimLit = applyDim(s.rimLit)
  const rimShade = applyDim(s.rimShade)
  const cavity = applyDim(s.cavity)
  const iconDark = applyDim(s.iconDark)
  const iconLit = applyDim(s.iconLit)

  ctx.save()

  // 1. Subtle grounded drop shadow beneath chip (fades with dim in edit-sheet focus)
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx + r * 0.06, cy + r * 0.09, r * 1.01, 0, Math.PI * 2)
  const shadowBase = theme === 'light' ? 0.18 : 0.52
  ctx.fillStyle = rgba(RUN_LOOKS[theme].shade, shadowBase * (1 - clampedDim * 0.72))
  ctx.fill()
  ctx.restore()

  // 2. Outer metallic coin rim bevel (studio softbox top-left -> dark flag bottom-right)
  const rimGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  rimGrad.addColorStop(0, rimLit)
  rimGrad.addColorStop(0.45, mid)
  rimGrad.addColorStop(1, rimShade)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = rimGrad
  ctx.fill()

  // 3. Recessed inner coin field with crisp die-struck inner shoulder shadow
  const fieldR = r * 0.84
  const fieldGrad = ctx.createLinearGradient(
    cx - fieldR * 0.85,
    cy - fieldR * 0.9,
    cx + fieldR * 0.95,
    cy + fieldR * 0.95
  )
  fieldGrad.addColorStop(0, spec)
  fieldGrad.addColorStop(0.38, mid)
  fieldGrad.addColorStop(0.82, deep)
  fieldGrad.addColorStop(1, mid)

  ctx.beginPath()
  ctx.arc(cx, cy, fieldR, 0, Math.PI * 2)
  ctx.fillStyle = fieldGrad
  ctx.fill()

  // Crisp cavity shoulder stroke inside the raised rim
  const shoulderGrad = ctx.createLinearGradient(cx - fieldR, cy - fieldR, cx + fieldR, cy + fieldR)
  shoulderGrad.addColorStop(0, cavity)
  shoulderGrad.addColorStop(0.55, 'rgba(0,0,0,0)')
  shoulderGrad.addColorStop(1, rimLit)
  ctx.beginPath()
  ctx.arc(cx, cy, fieldR, 0, Math.PI * 2)
  ctx.strokeStyle = shoulderGrad
  ctx.lineWidth = Math.max(0.8, r * 0.075)
  ctx.stroke()

  // 4. Subtle concentric Token Circles relief ring on coins without an icon (or Kept)
  if (metal === METAL_KEPT || !face) {
    const ringR = r * 0.56
    const ringW = Math.max(0.7, r * 0.05)
    ctx.save()
    ctx.globalAlpha = metal === METAL_KEPT ? 0.65 : 0.35
    ctx.beginPath()
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
    ctx.strokeStyle = cavity
    ctx.lineWidth = ringW
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx - r * 0.02, cy - r * 0.02, ringR - ringW * 0.7, 0, Math.PI * 2)
    ctx.strokeStyle = iconLit
    ctx.lineWidth = ringW * 0.75
    ctx.stroke()
    ctx.restore()
  }

  // 5. Struck relief icon (subtle lower-right shadow + crisp embossed highlight + metal face)
  if (face) {
    const box = r * 1.12
    const off = Math.max(0.5, r * 0.045)
    ctx.save()
    ctx.globalAlpha = 0.7
    drawTokenFace(ctx, face, cx + off, cy + off, box, iconDark)
    ctx.globalAlpha = 0.45
    drawTokenFace(ctx, face, cx - off * 0.65, cy - off * 0.65, box, iconLit)
    ctx.globalAlpha = 0.92
    drawTokenFace(ctx, face, cx, cy, box, metal === 4 || metal === 8 ? iconLit : iconDark)
    ctx.restore()
  }

  ctx.restore()
}
