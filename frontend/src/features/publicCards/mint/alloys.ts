import { RUN_LOOKS } from '../../whereItWent/run/looks'
import type { ThemeId } from '../../../core/themes'
import type { Metal } from '../../whereItWent/tones'

/** Linear reflectance F0 RGB tuple for real conductors (metals). */
export type LinearRgb = readonly [number, number, number]

/**
 * Physically measured linear F0 reflectance values for Token Circles metal alloys.
 * Text and UI hairlines continue to use the sRGB hexes in `whereItWent/tones.ts`.
 */
export const ALLOY_F0: Readonly<Record<number, LinearRgb>> = {
  0: [0.93, 0.45, 0.25], // Copper (Housing)
  1: [0.88, 0.62, 0.2], // Brass (Food)
  2: [0.72, 0.7, 0.66], // Cupronickel (Lifestyle)
  3: [0.34, 0.21, 0.12], // Bronze (Transport)
  4: [0.34, 0.36, 0.4], // Gunmetal (Bills & Subs)
  5: [0.5, 0.48, 0.43], // Pewter (Loans & Taxes)
  6: [0.92, 0.55, 0.48], // Rose gold (Health)
  7: [0.9, 0.76, 0.38], // Electrum (Family & Giving)
  8: [0.22, 0.21, 0.19], // Iron (Other)
  9: [0.93, 0.45, 0.25], // Kept: resolved per look via RUN_LOOKS[theme].keptF0
  10: [0.74, 0.14, 0.08], // Cuprite (Past 100 / Short)
  11: [0.3, 0.29, 0.27], // Unstruck dark blank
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
 * Resolve linear F0 and default patina growth for any `Metal` index (0..11) and look.
 * Optional per-coin deterministic jitter (`seed` in [0, 1]) varies F0 by +-6% like real struck planchets.
 */
export function resolveMetalPbr(
  metal: Metal,
  theme: ThemeId,
  seed = 0.5,
  jitterStrength = 0.06
): { f0: [number, number, number]; patina: number } {
  const isLight = theme === 'light'
  let base = ALLOY_F0[metal] ?? COPPER_F0
  let patina = 0.0

  if (metal === 9) {
    const look = RUN_LOOKS[theme]
    base = look.keptF0
    patina = look.keptPatina
  } else if (metal === 10) {
    base = isLight ? [0.62, 0.11, 0.06] : [0.74, 0.14, 0.08]
    patina = 0.04
  } else if (metal === 11) {
    base = isLight ? [0.54, 0.52, 0.48] : [0.3, 0.29, 0.27]
    patina = 0.0
  }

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
