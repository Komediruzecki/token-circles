import { CARD_PALETTES, mixHex } from '../whereItWent/tones'
import type { ThemePolarity, Tone } from '../whereItWent/model'

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Ageing oxidation factor in [0, 1] for a year layer of `age` years beneath the newest year in a
 * stack spanning `oldest` years. Returns 0 when labels are not four-digit years.
 */
export function oxidationOf(age: number, oldest: number): number {
  if (age <= 0) return 0
  return smoothstep(0.2, 1, age / Math.max(3, oldest))
}

/**
 * Compute per-layer oxidation for an ordered bottom-to-top list of labels.
 * Only year-only stacks age toward verdigris; labelled buckets (Cash, Stocks) keep plain alloys.
 */
export function layerOxidations(labels: readonly string[]): number[] {
  const years = labels.map((l) => (/^\d{4}$/.test(l.trim()) ? Number.parseInt(l.trim(), 10) : null))
  if (years.length === 0 || years.some((y) => y === null)) {
    return labels.map(() => 0)
  }
  const nums = years as number[]
  const newest = Math.max(...nums)
  const oldest = newest - Math.min(...nums)
  return nums.map((y) => oxidationOf(newest - y, oldest))
}

/**
 * Representative hex swatch for a layer coin in the 2D flat painter and UI keys.
 * Blends Patina Copper -> Bronze -> Verdigris along `oxidation`.
 */
export function agedMetalHex(
  theme: ThemePolarity,
  oxidation: number,
  isYearStack: boolean,
  alloyTone: Tone
): string {
  const pal = CARD_PALETTES[theme]
  if (!isYearStack) {
    return pal.metals[alloyTone]
  }
  const copper = pal.metals[0]
  const bronze = pal.metals[3]
  const verdigris = pal.metals[9]
  const ox = Math.max(0, Math.min(1, oxidation))
  const metal = mixHex(copper, bronze, smoothstep(0, 0.45, ox))
  return mixHex(metal, verdigris, smoothstep(0.25, 0.92, ox))
}

/** Plain Patina alloys for non-year buckets (distinct, restrained, never neon). */
export const BUCKET_ALLOYS: readonly Tone[] = [0, 1, 2, 3, 4, 5, 6, 7]
