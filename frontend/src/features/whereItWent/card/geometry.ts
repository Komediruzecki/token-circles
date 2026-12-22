/**
 * Unified tray unit geometry (CELL = 56, TOKEN_R = 23, WELL_R = 25.5) shared identically by
 * WebGL, 2D flat fallback, phone live tray, landscape 1200x900 card, portrait 1080x1350 card,
 * and Playwright pixel probes.
 */
export const CELL = 56
export const TOKEN_R = 23
export const WELL_R = 25.5

export type Axis = 'none' | 'column' | 'row'

export function trayWindow(axis: Axis): { w: number; h: number } {
  return {
    w: axis === 'column' ? 632 : 560,
    h: axis === 'row' ? 632 : 560,
  }
}

/** Slot centre in tray units, y down. Column 10 holds the coins past 100. */
export function trayPoint(col: number, row: number, axis: Axis): { x: number; y: number } {
  if (col < 10) return { x: 28 + CELL * col, y: 28 + CELL * row }
  return axis === 'row' ? { x: 28 + CELL * (9 - row), y: 604 } : { x: 604, y: 28 + CELL * row }
}

/** Landscape 4:3 card logical units and tray stamp transform. */
export const LANDSCAPE = {
  w: 1200,
  h: 900,
  k: 590 / 560,
  x: 55,
  y: 205,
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

/** Right-hand breakdown list bounds in landscape card units. */
export const LIST_X_NORMAL = 708
export const LIST_X_OVERFLOW = 752
export const LIST_RIGHT = 1140

/** Map a tray cell centre into landscape card units. */
export function landscapeCellCenter(col: number, row: number): { x: number; y: number } {
  const pt = trayPoint(col, row, 'column')
  return {
    x: LANDSCAPE.x + pt.x * LANDSCAPE.k,
    y: LANDSCAPE.y + pt.y * LANDSCAPE.k,
  }
}

export interface ListTypeMetrics {
  nameSize: number
  yearSize: number
  chipSize: number
  rowPitch: number
}

export function baseListMetrics(rowCount: number, hasOverflow: boolean): ListTypeMetrics {
  const safeCount = Math.max(1, rowCount)
  const rowPitch = Math.min(TRAY_SIZE / safeCount, 120)
  if (hasOverflow) {
    return {
      nameSize: safeCount >= 8 ? 30 : 32,
      yearSize: 20,
      chipSize: safeCount >= 8 ? 40 : 44,
      rowPitch,
    }
  }
  if (safeCount <= 5) {
    return { nameSize: 38, yearSize: 24, chipSize: 52, rowPitch }
  }
  if (safeCount <= 7) {
    return { nameSize: 34, yearSize: 22, chipSize: 46, rowPitch }
  }
  return { nameSize: 30, yearSize: 20, chipSize: 40, rowPitch }
}
