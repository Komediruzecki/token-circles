import type { ThemePolarity } from '../../whereItWent/model'
import type { Metal } from '../../whereItWent/tones'

/** Linear reflectance F0 RGB tuple for real conductors (metals). */
export type LinearRgb = readonly [number, number, number]

/**
 * Physically measured linear F0 reflectance values for Token Circles metal alloys.
 * Text and UI hairlines continue to use the sRGB hexes in `whereItWent/tones.ts`.
 */
export const ALLOY_F0: Readonly<Record<number, LinearRgb>> = {
  0: [0.93, 0.45, 0.25], // Copper (Housing): rich burnished copper (~0.56 sRGB saturation under Neutral)
  1: [0.88, 0.62, 0.2], // Brass (Food): warm antique brass
  2: [0.72, 0.7, 0.66], // Cupronickel (Lifestyle): cool satin silver-nickel
  3: [0.34, 0.21, 0.12], // Bronze (Transport): muted deep antique brown-bronze (matches chip & target)
  4: [0.34, 0.36, 0.4], // Gunmetal (Bills & Subs): luminous satin slate-steel
  5: [0.5, 0.48, 0.43], // Pewter (Loans & Taxes)
  6: [0.92, 0.55, 0.48], // Rose gold (Health): warm blush rose-gold
  7: [0.9, 0.76, 0.38], // Electrum (Family & Giving)
  8: [0.22, 0.21, 0.19], // Iron (Other)
  9: [0.93, 0.45, 0.25], // Kept: Copper core wearing rich verdigris patina on recessed faces
  10: [0.74, 0.14, 0.08], // Cuprite (Past 100 / Short)
  11: [0.3, 0.29, 0.27], // Unstruck dark blank (clearly legible above #100F0D dark ground)
}

/** Per-alloy default base roughness offset (added onto the coin's micro-roughness variation). */
export const ALLOY_ROUGHNESS: Readonly<Record<number, number>> = {
  0: 0.22,
  1: 0.22,
  2: 0.2,
  3: 0.26,
  4: 0.26,
  5: 0.25,
  6: 0.21,
  7: 0.2,
  8: 0.3,
  9: 0.24,
  10: 0.28,
  11: 0.36,
}

export const COPPER_F0: LinearRgb = [0.93, 0.45, 0.25]
export const BRASS_F0: LinearRgb = [0.88, 0.62, 0.2]

/**
 * Resolve linear F0 and default patina growth for any `Metal` index (0..11) and theme.
 * Optional per-coin deterministic jitter (`seed` in [0, 1]) varies F0 by +-6% like real struck planchets.
 */
export function resolveMetalPbr(
  metal: Metal,
  theme: ThemePolarity,
  seed = 0.5,
  jitterStrength = 0.06
): { f0: [number, number, number]; patina: number } {
  let base = ALLOY_F0[metal] ?? COPPER_F0
  let patina = 0.0

  if (metal === 9) {
    // Rich oxidized malachite-verdigris patina in recesses with bare burnished copper rims
    base = COPPER_F0
    patina = theme === 'dark' ? 0.78 : 0.8
  } else if (metal === 10) {
    // Deep oxidized red cuprite for overspent arc
    base = theme === 'dark' ? [0.74, 0.14, 0.08] : [0.62, 0.11, 0.06]
    patina = 0.04
  } else if (metal === 11) {
    // Unstruck blank planchet (satin pewter-graphite in dark mode so it reads cleanly above #100F0D)
    base = theme === 'dark' ? [0.3, 0.29, 0.27] : [0.54, 0.52, 0.48]
    patina = 0.0
  }

  // Deterministic +-jitterStrength natural alloy/polish variation
  const j = 1.0 + (seed - 0.5) * 2.0 * jitterStrength
  return {
    f0: [
      Math.min(1.0, Math.max(0.02, base[0] * j)),
      Math.min(1.0, Math.max(0.02, base[1] * j)),
      Math.min(1.0, Math.max(0.02, base[2] * j)),
    ],
    patina,
  }
}

/**
 * Jar patina growth curve by layer age (0 = newest 2026 -> 0.03, 2023 -> 0.60, oldest 2021 -> 0.85).
 * Calibrated with bare-copper rims so 2023 shows subtle recess verdigris (~4-6%) and 2021/2022
 * reach ~18-26% green while worn bare copper rims and ridges still gleam cleanly.
 */
export const JAR_PATINA_STOPS: readonly number[] = [0.03, 0.12, 0.32, 0.6, 0.78, 0.85]

export function jarPatinaFromOxidation(oxidation: number): number {
  const u = Math.max(0, Math.min(1, oxidation))
  return 0.03 + u * 0.82
}
