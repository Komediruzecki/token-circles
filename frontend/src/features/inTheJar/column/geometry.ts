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
  maxAmountRight: number
  labelFontSize: number
  minLabelFontSize: number
  amountFontSize: number
  minAmountFontSize: number
  minLeaderGap: number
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
  maxAmountRight: 676,
  labelFontSize: 24,
  minLabelFontSize: 18,
  amountFontSize: 29,
  minAmountFontSize: 22,
  minLeaderGap: 12,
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
  maxAmountRight: 716,
  labelFontSize: 28,
  minLabelFontSize: 21,
  amountFontSize: 35,
  minAmountFontSize: 26,
  minLeaderGap: 12,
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
    maxAmountRight: viewportW - sideBleed,
    labelFontSize: tight ? 13 : 15,
    minLabelFontSize: 13,
    amountFontSize: tight ? 16 : 19,
    minAmountFontSize: 16,
    minLeaderGap: 8,
    minLabelGap: 30,
    objectCenterX: 0,
    objectMaxWidth: 0,
    objectMaxHeight: 0,
    mirrorUnits,
  }
}

export interface LeaderFitRow {
  readonly label: string
  readonly value: string
}

export interface LeaderFitResult {
  readonly labelFontSize: number
  readonly amountFontSize: number
  readonly amountRight: number
  readonly labels: readonly string[]
}

export type TextWidthMeasurer = (text: string, weight: number, sizePx: number) => number

const UI_MEASURE_FONT = '"IBM Plex Sans", system-ui, sans-serif'
let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined

/** Fallback proportional width estimate when no 2D canvas context exists (e.g. jsdom). */
export function estimateUiTextWidth(text: string, weight: number, sizePx: number): number {
  const weightScale = weight >= 500 ? 1.03 : 1.0
  let units = 0
  for (const ch of text) {
    if (ch === ' ') units += 0.27
    else if (/[ilI1.,'!:;|]/.test(ch)) units += 0.28
    else if (/[fjrt()\-/]/.test(ch)) units += 0.36
    else if (/[mwMW@%]/.test(ch)) units += 0.84
    else if (/[A-Z€$£¥0-9]/.test(ch)) units += 0.61
    else units += 0.54
  }
  return units * sizePx * weightScale
}

/** Build a canvas-backed UI font measurer (falls back cleanly to `estimateUiTextWidth` in jsdom). */
export function makeUiTextMeasurer(ctx?: CanvasRenderingContext2D | null): TextWidthMeasurer {
  let active = ctx
  if (!active && typeof document !== 'undefined') {
    if (sharedMeasureCtx === undefined) {
      const c = document.createElement('canvas')
      sharedMeasureCtx = c.getContext('2d')
    }
    active = sharedMeasureCtx
  }
  if (!active || typeof active.measureText !== 'function') {
    return estimateUiTextWidth
  }
  const target = active
  return (text: string, weight: number, sizePx: number): number => {
    target.font = `${weight} ${sizePx}px ${UI_MEASURE_FONT}`
    const measured = target.measureText(text).width
    // jsdom stubs measureText -> 0; fall back to proportional estimate so unit tests measure accurately
    return measured > 0 || text.length === 0 ? measured : estimateUiTextWidth(text, weight, sizePx)
  }
}

function ellipsizeLabel(
  label: string,
  maxW: number,
  sizePx: number,
  measure: TextWidthMeasurer
): string {
  if (measure(label, 400, sizePx) <= maxW) return label
  const ellipsis = '…'
  const ellW = measure(ellipsis, 400, sizePx)
  if (maxW <= ellW) return ellipsis
  let lo = 0
  let hi = label.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    const candidate = `${label.slice(0, mid).trimEnd()}${ellipsis}`
    if (measure(candidate, 400, sizePx) <= maxW) lo = mid
    else hi = mid - 1
  }
  const trimmed = label.slice(0, lo).trimEnd()
  return trimmed.length > 0 ? `${trimmed}${ellipsis}` : ellipsis
}

/**
 * Shared leader-row text fitter for landscape cards, portrait cards, and live phone columns.
 * Keeps example/short labels at default sizes and right edge; widens up to `maxAmountRight`
 * if needed; steps all rows down together toward `(minLabelFontSize, minAmountFontSize)`; and
 * shortens any still-overflowing label with an ellipsis so `minLeaderGap` is always preserved.
 */
export function fitLeaderRows(
  rows: readonly LeaderFitRow[],
  stage: CardStageGeometry,
  measure: TextWidthMeasurer = makeUiTextMeasurer()
): LeaderFitResult {
  if (rows.length === 0) {
    return {
      labelFontSize: stage.labelFontSize,
      amountFontSize: stage.amountFontSize,
      amountRight: stage.amountRight,
      labels: [],
    }
  }

  const requiredRight = (ls: number, as: number): number => {
    const labelX = stage.leaderEndX + ls * 0.5
    let worst = 0
    for (const r of rows) {
      const end =
        labelX + measure(r.label, 400, ls) + stage.minLeaderGap + measure(r.value, 500, as)
      if (end > worst) worst = end
    }
    return worst
  }

  // 1. Default sizes at default right edge (leaves example card 100% unchanged)
  const reqDefault = requiredRight(stage.labelFontSize, stage.amountFontSize)
  if (reqDefault <= stage.amountRight) {
    return {
      labelFontSize: stage.labelFontSize,
      amountFontSize: stage.amountFontSize,
      amountRight: stage.amountRight,
      labels: rows.map((r) => r.label),
    }
  }

  // 2. Default sizes widened up to maxAmountRight
  if (reqDefault <= stage.maxAmountRight) {
    return {
      labelFontSize: stage.labelFontSize,
      amountFontSize: stage.amountFontSize,
      amountRight: Math.min(stage.maxAmountRight, Math.ceil(reqDefault)),
      labels: rows.map((r) => r.label),
    }
  }

  // 3. Step all rows down together toward (minLabelFontSize, minAmountFontSize) at maxAmountRight
  const labelSpan = Math.max(0, stage.labelFontSize - stage.minLabelFontSize)
  const amountSpan = Math.max(0, stage.amountFontSize - stage.minAmountFontSize)
  const steps = Math.max(1, labelSpan, amountSpan)
  for (let s = 1; s <= steps; s++) {
    const u = s / steps
    const ls = Math.round(stage.labelFontSize - labelSpan * u)
    const as = Math.round(stage.amountFontSize - amountSpan * u)
    if (requiredRight(ls, as) <= stage.maxAmountRight) {
      return {
        labelFontSize: ls,
        amountFontSize: as,
        amountRight: stage.maxAmountRight,
        labels: rows.map((r) => r.label),
      }
    }
  }

  // 4. At minimum sizes and maxAmountRight, shorten any row's label with an ellipsis
  const ls = stage.minLabelFontSize
  let as = stage.minAmountFontSize
  const right = stage.maxAmountRight
  const labelX = stage.leaderEndX + ls * 0.5

  // Last-resort safeguard only if an extraordinarily wide amount leaves < 24 px for the label
  let maxAmountW = 0
  for (const r of rows) {
    const aw = measure(r.value, 500, as)
    if (aw > maxAmountW) maxAmountW = aw
  }
  while (as > 12 && right - labelX - stage.minLeaderGap - maxAmountW < 24) {
    as -= 1
    maxAmountW = 0
    for (const r of rows) {
      const aw = measure(r.value, 500, as)
      if (aw > maxAmountW) maxAmountW = aw
    }
  }

  const labels = rows.map((r) => {
    const aw = measure(r.value, 500, as)
    const maxLabelW = Math.max(0, right - labelX - stage.minLeaderGap - aw)
    return ellipsizeLabel(r.label, maxLabelW, ls, measure)
  })

  return {
    labelFontSize: ls,
    amountFontSize: as,
    amountRight: right,
    labels,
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
