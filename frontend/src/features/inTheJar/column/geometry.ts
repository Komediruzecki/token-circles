import { GLASS_OUTER_RADIUS } from '../model'
import { JAR, JAR_COS, JAR_SIN, JAR_WIN } from './plan'
import type { JarLayoutModel } from '../model'

export const COS_PITCH = JAR_COS
export const SIN_PITCH = JAR_SIN

/** Renderer window in column units: x in [-124..124], y from 46 below foot to 92 above rim. */
export const COL_WIN_W = JAR_WIN.w
export const COL_WIN_HALF_W = JAR_WIN.w * 0.5
export const COL_WIN_BELOW_FOOT = JAR_WIN.below
export const COL_WIN_ABOVE_RIM = 92

export function columnWindow(columnHeight: number = JAR.h): {
  w: number
  h: number
  belowFoot: number
  aboveRim: number
} {
  return {
    w: COL_WIN_W,
    h: JAR_WIN.h(columnHeight),
    belowFoot: COL_WIN_BELOW_FOOT,
    aboveRim: COL_WIN_ABOVE_RIM,
  }
}

/** Screen Y pixel for a column height `yUnits` (units above the glass foot) at scale `pxPerUnit`. */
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
  leaderStartX: number
  leaderEndX: number
  amountRight: number
  labelFontSize: number
  amountFontSize: number
  minLabelGap: number
  objectCenterX: number
  objectMaxWidth: number
  objectMaxHeight: number
  mirrorUnits: number
}

export const LANDSCAPE_STAGE: CardStageGeometry = {
  w: 1200,
  h: 900,
  columnHeight: JAR.h,
  pxPerUnit: 1.44,
  colLeft: 76,
  colWidth: GLASS_OUTER_RADIUS * 2 * 1.44,
  colCenterX: 220,
  footY: 756,
  rimY: Math.round(756 - JAR.h * COS_PITCH * 1.44),
  leaderStartX: 220 + 156,
  leaderEndX: 220 + 186,
  amountRight: 618,
  labelFontSize: 24,
  amountFontSize: 29,
  minLabelGap: 34,
  objectCenterX: 942,
  objectMaxWidth: 306,
  objectMaxHeight: 250,
  mirrorUnits: 40,
}

export const PORTRAIT_STAGE: CardStageGeometry = {
  w: 1080,
  h: 1350,
  columnHeight: JAR.h,
  pxPerUnit: 1.7,
  colLeft: 72,
  colWidth: GLASS_OUTER_RADIUS * 2 * 1.7,
  colCenterX: 242,
  footY: 1146,
  rimY: Math.round(1146 - JAR.h * COS_PITCH * 1.7),
  leaderStartX: 242 + 182,
  leaderEndX: 242 + 214,
  amountRight: 690,
  labelFontSize: 28,
  amountFontSize: 35,
  minLabelGap: 42,
  objectCenterX: 866,
  objectMaxWidth: 290,
  objectMaxHeight: 240,
  mirrorUnits: 40,
}

/**
 * Compute live phone stage geometry across the full-bleed phone stage width `stageW`
 * (390 px on a 390 px phone, 320 px on a 320 px phone; `.columnFrame` bleeds `-20px` past
 * `.mobileColumn` so contact shadows and coloured glass light reach the screen edge unclipped).
 * Uses `k = 0.0019 * stageW` and 30 px minimum label separation (Section 4.3).
 */
export function phoneStageGeometry(
  stageW: number,
  columnHeight: number = JAR.h,
  sideBleed = 20
): CardStageGeometry {
  const viewportW = Math.max(300, stageW)
  const pxPerUnit = 0.0019 * viewportW
  const colWidth = GLASS_OUTER_RADIUS * 2 * pxPerUnit
  const colCenterX = sideBleed + 100 * pxPerUnit + 4
  const colLeft = colCenterX - 100 * pxPerUnit
  const topPad = 26
  const footY = Math.round(topPad + columnHeight * COS_PITCH * pxPerUnit)
  const rimY = Math.round(footY - columnHeight * COS_PITCH * pxPerUnit)
  const frontFootY = footY + 100 * SIN_PITCH * pxPerUnit
  const mirrorUnits = 26
  const h = Math.round(frontFootY + mirrorUnits * pxPerUnit + 6)
  const tight = viewportW < 350

  return {
    w: viewportW,
    h,
    columnHeight,
    pxPerUnit,
    colLeft,
    colWidth,
    colCenterX,
    footY,
    rimY,
    leaderStartX: colCenterX + 100 * pxPerUnit + (tight ? 6 : 8),
    leaderEndX: colCenterX + 100 * pxPerUnit + (tight ? 18 : 26),
    amountRight: viewportW - sideBleed,
    labelFontSize: tight ? 13 : 15,
    amountFontSize: tight ? 16 : 19,
    minLabelGap: 30,
    objectCenterX: 0,
    objectMaxWidth: 0,
    objectMaxHeight: 0,
    mirrorUnits,
  }
}

/**
 * Spread leader label Y positions vertically (bottom-to-top) so adjacent labels stay at least
 * `minGap` px apart without rising above `topBound`. Mirrors `REF/card.js` L61-64.
 */
export function resolveLeaderYs(
  rawYs: readonly number[],
  minGap: number,
  topBound: number,
  isGoal = false
): number[] {
  if (rawYs.length === 0) return []
  const ys = [...rawYs]
  for (let i = 1; i < ys.length; i++) {
    ys[i] = Math.min(ys[i]!, ys[i - 1]! - minGap)
  }
  const over = topBound - ys[ys.length - 1]!
  if (over > 0) {
    ys[ys.length - 1] = topBound
    for (let i = ys.length - 2; i >= 0; i--) {
      ys[i] = Math.max(ys[i]!, ys[i + 1]! + minGap)
    }
  }
  if (isGoal && rawYs.length >= 2 && rawYs[0]! < rawYs[1]!) {
    ys[0] = Math.min(rawYs[0]!, rawYs[1]! - minGap)
    ys[1] = rawYs[1]!
  }
  return ys
}

/** Exact resolved label/amount centre Y for every layer (plus goal line if active). */
export function amountCenters(layout: JarLayoutModel, stage: CardStageGeometry): number[] {
  const rawYs = layout.layers.map((layer) => layerScreenY(stage.footY, layer.midY, stage.pxPerUnit))
  const isGoal = Boolean(layout.plan.goal && layout.layers.length > 0)
  if (isGoal && layout.plan.goal) {
    rawYs.push(layerScreenY(stage.footY, layout.plan.goal.y, stage.pxPerUnit))
  }
  const topBound = layerScreenY(stage.footY, layout.columnHeight, stage.pxPerUnit) + 8
  return resolveLeaderYs(rawYs, stage.minLabelGap, topBound, isGoal)
}
