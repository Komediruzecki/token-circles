/**
 * Unified Still Standing sculpture & card layout geometry shared by WebGL, 2D flat fallback,
 * phone live stage, landscape 1200x900 card, portrait 1080x1350 card, and automated tests.
 */
export type Axis = 'none' | 'column' | 'row'

/**
 * Sculpture stamp window dimensions in card units:
 * - Landscape (`column`): 640 x 600 (x 40..680, y 184..784) at 50 deg elevation
 * - Phone & Portrait (`none` / `row`): 640 x 560 at 58 deg elevation
 */
export function trayWindow(axis: Axis): { w: number; h: number } {
  if (axis === 'column') {
    return { w: 640, h: 600 }
  }
  return { w: 640, h: 560 }
}

/** Landscape 4:3 card logical units and Still Standing ring stamp transform (x 40..680). */
export const LANDSCAPE = {
  w: 1200,
  h: 900,
  k: 1,
  x: 40,
  y: 184,
} as const

/** Portrait 4:5 feed card logical units. */
export const PORTRAIT = {
  w: 1080,
  h: 1350,
} as const

export const CARD_W = LANDSCAPE.w
export const CARD_H = LANDSCAPE.h
export const CARD_MARGIN = 60

export const TRAY_Y = 210
export const TRAY_SIZE = 580

/** Headline, subline, and footer baselines in landscape card units. */
export const HEADLINE_Y = 108
export const SUBLINE_Y = 148
export const FOOTER_Y = 858

/** Right-hand breakdown list bounds in landscape card units (always starts at 752 beside 640w ring). */
export const LIST_X_OVERFLOW = 752
export const LIST_RIGHT = 1140

export interface ListTypeMetrics {
  nameSize: number
  yearSize: number
  chipSize: number
  rowPitch: number
}

export function baseListMetrics(rowCount: number, hasOverflow: boolean): ListTypeMetrics {
  const safeCount = Math.max(1, rowCount)
  const rowPitch = Math.min(TRAY_SIZE / safeCount, 114)
  if (hasOverflow) {
    return {
      nameSize: safeCount >= 8 ? 28 : 30,
      yearSize: 20,
      chipSize: safeCount >= 8 ? 40 : 44,
      rowPitch,
    }
  }
  if (safeCount <= 5) {
    return { nameSize: 34, yearSize: 22, chipSize: 48, rowPitch }
  }
  if (safeCount <= 7) {
    return { nameSize: 31, yearSize: 20, chipSize: 44, rowPitch }
  }
  return { nameSize: 28, yearSize: 19, chipSize: 38, rowPitch }
}
