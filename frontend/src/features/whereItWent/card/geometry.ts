/**
 * Shared 1200 x 900 logical card unit geometry used identically by WebGL, flat 2D fallback,
 * live preview, PNG export, GIF export, and Playwright pixel probes.
 */
export const CARD_W = 1200
export const CARD_H = 900
export const CARD_MARGIN = 60

export const TRAY_X = 60
export const TRAY_Y = 204
export const TRAY_SIZE = 592
export const TRAY_RADIUS = 20

/** Cell pitch and centres in card units. */
export const CELL_ORIGIN_X = 104
export const CELL_ORIGIN_Y = 248
export const CELL_STEP = 56
export const WELL_RADIUS = 26.5
export const TOKEN_RADIUS = 25

/** Copper overflow 11th column x-centre (outside tray right bezel). */
export const COPPER_COL_X = 689

/** WebGL / tray stamp rectangle in card units (includes room for bezel shadow and column 10). */
export const STAMP_X = 44
export const STAMP_Y = 172
export const STAMP_W = 684
export const STAMP_H = 656

/** Headline, subline, and footer baselines in card units. */
export const HEADLINE_Y = 108
export const SUBLINE_Y = 148
export const FOOTER_Y = 858

/** Right-hand breakdown list bounds. */
export const LIST_X_NORMAL = 708
export const LIST_X_OVERFLOW = 752
export const LIST_RIGHT = 1140

export function cellCenter(col: number, row: number): { x: number; y: number } {
  if (col === 10) {
    return { x: COPPER_COL_X, y: CELL_ORIGIN_Y + CELL_STEP * row }
  }
  return {
    x: CELL_ORIGIN_X + CELL_STEP * col,
    y: CELL_ORIGIN_Y + CELL_STEP * row,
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
