/**
 * Per-look glass material parameters and pure OKLab colour math for In the Jar.
 * Values ported directly from the validated round-1 reference (`REF/glass.js`).
 * Kept free of `three` so 2D fallback, builder swatches, and unit tests share one source.
 */
import type { ThemeId } from '../../../core/themes'

export type LinearRgb3 = readonly [number, number, number]

export interface GlassLook {
  readonly light: boolean
  readonly card: string
  readonly lamp: string
  readonly toward: readonly [number, number, number]
  readonly young: string
  readonly old: string
  readonly warm: string
  readonly sigma: number
  readonly hold: number
  readonly holdOld: number
  readonly holdYoung: number
  readonly holdWarm: number
  readonly deepWarm: number
  readonly glow: number
  readonly see: number
  readonly under: number
  readonly strip: number
  readonly wall: number
  readonly spill: number
  readonly win: number
  readonly cards: number
}

export const GLASS_LOOKS: Readonly<Record<ThemeId, GlassLook>> = {
  dark: {
    light: false,
    card: '#0f1c40',
    lamp: '#d4e5ff',
    toward: [0.56, 0.62, 0.55],
    young: '#8fc9ff',
    old: '#1f52c4',
    warm: '#ffb35c',
    sigma: 0.55,
    hold: 0.26,
    holdOld: 0.35,
    holdYoung: 1.45,
    holdWarm: 1.7,
    deepWarm: 0.45,
    glow: 0.55,
    see: 1.0,
    under: 0.1,
    strip: 6.0,
    wall: 0.5,
    spill: 0.9,
    win: 1.0,
    cards: 0,
  },
  dusk: {
    light: false,
    card: '#22264b',
    lamp: '#ffcaa2',
    toward: [0.8, 0.3, 0.52],
    young: '#dcc9ff',
    old: '#5f45b4',
    warm: '#ff9f5e',
    sigma: 0.55,
    hold: 0.27,
    holdOld: 0.35,
    holdYoung: 1.4,
    holdWarm: 1.7,
    deepWarm: 0.45,
    glow: 0.55,
    see: 0.9,
    under: 0.1,
    strip: 3.0,
    wall: 0.5,
    spill: 0.8,
    win: 0.9,
    cards: 0,
  },
  patina: {
    light: false,
    card: '#211c17',
    lamp: '#f6d9bf',
    toward: [0.6, 0.6, 0.53],
    young: '#9fdcc3',
    old: '#1c6a52',
    warm: '#ee9258',
    sigma: 0.55,
    hold: 0.24,
    holdOld: 0.35,
    holdYoung: 1.4,
    holdWarm: 1.7,
    deepWarm: 0.45,
    glow: 0.55,
    see: 0.9,
    under: 0.1,
    strip: 4.8,
    wall: 0.44,
    spill: 0.8,
    win: 0.95,
    cards: 0,
  },
  light: {
    light: true,
    card: '#faf6ee',
    lamp: '#fffaf0',
    toward: [0.6, 0.6, 0.53],
    young: '#a4d8c6',
    old: '#2f8a70',
    warm: '#dc9236',
    sigma: 1.25,
    hold: 0.14,
    holdOld: 0.9,
    holdYoung: 1.6,
    holdWarm: 1.2,
    deepWarm: 0.3,
    glow: 0.5,
    see: 1.25,
    under: 0.75,
    strip: 0.6,
    wall: 0.15,
    spill: 0.12,
    win: 2.2,
    cards: 0.9,
  },
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function linearToSrgb(c: number): number {
  const clamped = Math.min(1, Math.max(0, c))
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
}

export function hexToLinearRgb(hex: string): LinearRgb3 {
  const n = Number.parseInt(hex.slice(1), 16)
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ]
}

export function linearRgbToCss(v: LinearRgb3, alpha = 1): string {
  const r = Math.round(255 * linearToSrgb(v[0]))
  const g = Math.round(255 * linearToSrgb(v[1]))
  const b = Math.round(255 * linearToSrgb(v[2]))
  return `rgba(${r},${g},${b},${alpha})`
}

export function linearRgbToHex(v: LinearRgb3): string {
  const ch = (c: number) =>
    Math.round(255 * linearToSrgb(c))
      .toString(16)
      .padStart(2, '0')
  return `#${ch(v[0])}${ch(v[1])}${ch(v[2])}`
}

function toOklab(v: LinearRgb3): readonly [number, number, number] {
  const [x, y, z] = v
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z)
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z)
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function fromOklab(lab: readonly [number, number, number]): LinearRgb3 {
  const [L, a, b] = lab
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v: number) => Math.min(1, Math.max(0.004, v))
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

export function oklabMixLinear(a: LinearRgb3, b: LinearRgb3, t: number): LinearRgb3 {
  const x = toOklab(a)
  const y = toOklab(b)
  return fromOklab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t])
}

/** Year glass colour in sRGB hex for a layer's normalized `age` (`1` = oldest, `0` = newest). */
export function jarLayerColorHex(lookId: ThemeId, age: number): string {
  const G = GLASS_LOOKS[lookId]
  const young = hexToLinearRgb(G.young)
  const old = hexToLinearRgb(G.old)
  return linearRgbToHex(oklabMixLinear(young, old, Math.pow(Math.max(0, Math.min(1, age)), 0.75)))
}
