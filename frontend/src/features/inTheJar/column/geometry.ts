import { COLUMN_PITCH_RAD, GLASS_INNER_RADIUS, GLASS_OUTER_RADIUS } from '../model'
import type { JarLayoutModel } from '../model'

export const COS_PITCH = Math.cos(COLUMN_PITCH_RAD)
export const SIN_PITCH = Math.sin(COLUMN_PITCH_RAD)

/** Renderer window padding in column units (x: -112..112, y: -14 below foot to H+46 above rim). */
export const COL_WIN_HALF_W = 112
export const COL_WIN_W = 224
export const COL_WIN_BELOW_FOOT = 14
export const COL_WIN_ABOVE_RIM = 46

export function columnWindow(columnHeight: number): {
  w: number
  h: number
  belowFoot: number
  aboveRim: number
} {
  return {
    w: COL_WIN_W,
    h: columnHeight + COL_WIN_BELOW_FOOT + COL_WIN_ABOVE_RIM,
    belowFoot: COL_WIN_BELOW_FOOT,
    aboveRim: COL_WIN_ABOVE_RIM,
  }
}

/**
 * Exact cylindrical Snell refraction through the 6-unit borosilicate glass wall (n = 1.5,
 * inner radius 94, outer radius 100). Maps normalized horizontal coordinate `s = x / 100`
 * (|s| <= 0.94) to the inner sampling x coordinate in column units.
 */
export function refractX(s: number): number {
  const clamped = Math.max(-0.94, Math.min(0.94, s))
  const n = 1.5
  const rRatio = GLASS_INNER_RADIUS / GLASS_OUTER_RADIUS // 0.94
  const th = Math.asin(clamped) + Math.asin(clamped / (n * rRatio)) - Math.asin(clamped / n)
  return GLASS_INNER_RADIUS * Math.sin(th)
}

/** Screen Y pixel for a column height `y` (units above the glass foot) at scale `k`. */
export function layerScreenY(footY: number, yUnits: number, pxPerUnit: number): number {
  return footY - yUnits * COS_PITCH * pxPerUnit
}

export interface CardStageGeometry {
  w: number
  h: number
  columnHeight: number
  pxPerUnit: number
  colLeft: number
  colWidth: number
  colCenterX: number
  footY: number
  rimY: number
  objectLeft: number
  objectMaxWidth: number
  amountRight: number
  amountFontSize: number
}

export const LANDSCAPE_STAGE: CardStageGeometry = {
  w: 1200,
  h: 900,
  columnHeight: 556,
  pxPerUnit: 1.24,
  colLeft: 96,
  colWidth: 248,
  colCenterX: 96 + 124,
  footY: 790,
  rimY: 104,
  objectLeft: 372,
  objectMaxWidth: 216,
  amountRight: 700,
  amountFontSize: 28,
}

export const PORTRAIT_STAGE: CardStageGeometry = {
  w: 1080,
  h: 1350,
  columnHeight: 516,
  pxPerUnit: 1.62,
  colLeft: 136,
  colWidth: 324,
  colCenterX: 136 + 162,
  footY: 1062,
  rimY: 230,
  objectLeft: 500,
  objectMaxWidth: 320,
  amountRight: 1016,
  amountFontSize: 40,
}

/** Compute live phone stage geometry inside content width `contentW` (350px on a 390px iPhone). */
export function phoneStageGeometry(contentW: number, columnHeight = 556): CardStageGeometry {
  const safeW = Math.max(280, contentW)
  const pxPerUnit = 0.0017 * safeW
  const colWidth = GLASS_OUTER_RADIUS * 2 * pxPerUnit
  const colLeft = Math.round(safeW * 0.085)
  const colCenterX = colLeft + colWidth * 0.5
  const topPad = Math.round(COL_WIN_ABOVE_RIM * pxPerUnit * 0.65)
  const footY = Math.round(topPad + columnHeight * COS_PITCH * pxPerUnit)
  const rimY = Math.round(footY - columnHeight * COS_PITCH * pxPerUnit)
  const objectLeft = Math.round(colLeft + colWidth + safeW * 0.04)
  const objectMaxWidth = Math.round(Math.min(148, safeW * 0.38))
  const h = Math.round(footY + COL_WIN_BELOW_FOOT * pxPerUnit + 8)
  return {
    w: safeW,
    h,
    columnHeight,
    pxPerUnit,
    colLeft,
    colWidth,
    colCenterX,
    footY,
    rimY,
    objectLeft,
    objectMaxWidth,
    amountRight: safeW,
    amountFontSize: safeW < 310 ? 15 : 17,
  }
}

/** Exact amount centre Y for every layer in `layout` for the given stage geometry. */
export function amountCenters(layout: JarLayoutModel, stage: CardStageGeometry): number[] {
  return layout.layers.map((layer) => layerScreenY(stage.footY, layer.midY, stage.pxPerUnit))
}
