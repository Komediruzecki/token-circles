/**
 * Where everything on the Retirement projection chart goes, as one pure function.
 *
 * The chart draws at one SVG unit per CSS pixel (components/charts/chartBox.ts), at whatever size
 * its card leaves it. This module turns that size and the projection into the drawing: the scale,
 * the paths, every lifestyle's target line in its own colour with its name and target on it, the
 * point each lifestyle is reached, and the labels at the line's end. The labels go through
 * layoutLabels, so none of them covers another or the end marker; one that finds no room is
 * listed in `legend` for the page to show under the chart.
 *
 * No Solid and no DOM: projectionLayout.test.ts runs it over the plans that used to pile labels on
 * top of each other.
 */
import { formatPercent } from '../../../../shared/i18n/format'
import { layoutLabels, textWidth } from '../../components/charts/labelLayout'
import { RETIREMENT } from './retirement.messages'
import {
  curveValAt,
  projectionScale,
  rangeEnd,
  shortLabel,
  tickMoney,
  yPosition,
} from './retirementMath'
import type { LabelRequest, PlacedLabel, Rect, Segment } from '../../components/charts/labelLayout'
import type { ChartPoint, ChartScale } from './retirementMath'

/** How many lifestyle colours the themes define (--chart-lifestyle-1 to -4). */
export const LIFESTYLE_COLOURS = 4

export interface LifestyleLine {
  id: string
  label: string
  /** The target in the chart's money (today's or future), where its line is drawn. */
  target: number
  /** The target in today's money, for the label. */
  targetToday: number
  /** Where the line is first reached, or null when it is not reached within the horizon. */
  crossing: { xYr: number; age: number | null; monthLabel: string } | null
}

export interface ProjectionLayoutInput {
  width: number
  height: number
  narrow: boolean
  points: ChartPoint[]
  lifestyles: LifestyleLine[]
  showBand: boolean
  showMarkers: boolean
  nominal: boolean
  /** The first year on the axis when there are no points. */
  startYr: number
  currency: string
  /** Short money for labels ("€1.25M"); the page passes compactMoney with its currency. */
  money: (amount: number) => string
}

export interface DrawnTarget {
  id: string
  /** 1-based colour slot: --chart-lifestyle-N. */
  colour: number
  y: number
  label: PlacedLabel | null
  text: string
}

export interface DrawnCrossing {
  id: string
  colour: number
  cx: number
  cy: number
  tag: PlacedLabel | null
  text: string
}

export interface LegendEntry {
  id: string
  kind: 'target' | 'crossing' | 'band' | 'end'
  colour: number | null
  text: string
}

export interface ProjectionLayout {
  W: number
  H: number
  pad: { top: number; right: number; bottom: number; left: number }
  pw: number
  ph: number
  scale: ChartScale
  gridVals: number[]
  tickText: (v: number) => string
  xTicks: number[]
  xPos: (yr: number) => number
  yPos: (val: number) => number
  mainPath: string | null
  band: { hiPath: string; loPath: string } | null
  end: { x: number; y: number; caption: string; value: string; label: PlacedLabel | null } | null
  hiLabel: PlacedLabel | null
  loLabel: PlacedLabel | null
  targets: DrawnTarget[]
  crossings: DrawnCrossing[]
  legend: LegendEntry[]
}

const LINE_H = 14
const TAG_H = 22
const END_H = 30
const DOT = 6

function pathOf(
  pts: ChartPoint[],
  pick: (p: ChartPoint) => number,
  xPos: (yr: number) => number,
  yPos: (v: number) => number
) {
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xPos(p.xYr).toFixed(1)} ${yPos(pick(p)).toFixed(1)}`)
    .join(' ')
}

function segmentsOf(
  pts: ChartPoint[],
  pick: (p: ChartPoint) => number,
  xPos: (yr: number) => number,
  yPos: (v: number) => number
): Segment[] {
  const out: Segment[] = []
  for (let i = 1; i < pts.length; i++) {
    out.push({
      x1: xPos(pts[i - 1]!.xYr),
      y1: yPos(pick(pts[i - 1]!)),
      x2: xPos(pts[i]!.xYr),
      y2: yPos(pick(pts[i]!)),
    })
  }
  return out
}

/**
 * The text on a lifestyle's target line: its name and what it needs, in `room` px. A name is cut
 * only when the whole label would not fit the plot, and then only as far as it has to be.
 */
export function targetText(line: LifestyleLine, money: (n: number) => string, room: number) {
  const amount = ` · ${money(line.target)}`
  const full = `${line.label}${amount}`
  if (textWidth(full, 12, 500) <= room) return full
  const chars = Array.from(line.label)
  for (let n = chars.length - 1; n >= 4; n--) {
    const text = `${shortLabel(line.label, n)}${amount}`
    if (textWidth(text, 12, 500) <= room) return text
  }
  return `${shortLabel(line.label, 4)}${amount}`
}

/** The text on the tag where a lifestyle is reached: the age, or the month without a birth date. */
export function crossingText(line: LifestyleLine, narrow: boolean): string {
  const c = line.crossing
  if (!c) return ''
  if (c.age === null)
    return narrow
      ? c.monthLabel
      : RETIREMENT.monthOf({ month: c.monthLabel, lifestyle: shortLabel(line.label, 24) })
  const age = Math.floor(c.age)
  return narrow
    ? RETIREMENT.age({ age })
    : RETIREMENT.ageOf({ age, lifestyle: shortLabel(line.label, 24) })
}

export function layoutProjection(input: ProjectionLayoutInput): ProjectionLayout {
  const { width: W, height: H, narrow, points: pts, showBand, showMarkers, money } = input
  const last = pts[pts.length - 1]

  // The y scale first: the left padding is as wide as its longest tick label.
  const roughPh = H - 40
  const scale = projectionScale({
    points: pts,
    targets: input.lifestyles.map((l) => l.target),
    showBand,
    showMarkers,
    phone: narrow && roughPh < 260,
  })
  const tickText = (v: number) => tickMoney(v, input.currency)
  const tickW = Math.max(...scale.gridVals.map((v) => textWidth(tickText(v))))

  const caption = narrow ? RETIREMENT.end : RETIREMENT.projected
  const endValue = last ? money(last.val) : ''
  const endW = Math.max(textWidth(caption), textWidth(endValue, 12, 600))
  const bandW = showBand ? textWidth(rangeEnd(3)) : 0

  const pad = {
    top: 12,
    right: Math.max(endW, bandW) + 14,
    bottom: 28,
    left: Math.max(36, tickW + 12),
  }
  const pw = Math.max(40, W - pad.left - pad.right)
  const ph = Math.max(40, H - pad.top - pad.bottom)
  const plotRight = pad.left + pw
  const plotBottom = pad.top + ph

  const minYr = pts[0]?.xYr ?? input.startYr
  const maxYr = last?.xYr ?? minYr + 25
  const xPos = (yr: number) => pad.left + ((yr - minYr) / Math.max(1, maxYr - minYr)) * pw
  const yPos = (val: number) => yPosition(val, scale, pad.top, plotBottom)
  const inPlot = (y: number) => y >= pad.top - 0.5 && y <= plotBottom + 0.5

  // One tick every 90 px or so, never fewer than three.
  const xCount = Math.max(2, Math.min(8, Math.floor(pw / 90)))
  const xTicks = Array.from(
    new Set(
      Array.from({ length: xCount + 1 }, (_, i) =>
        Math.round(minYr + ((maxYr - minYr) / xCount) * i)
      )
    )
  )

  const mainPath = pts.length > 1 ? pathOf(pts, (p) => p.val, xPos, yPos) : null
  const band =
    showBand && pts.length > 1
      ? {
          hiPath: pathOf(pts, (p) => p.hi, xPos, yPos),
          loPath: pathOf(pts, (p) => p.lo, xPos, yPos),
        }
      : null

  // Lines a label should keep off.
  const lines: Segment[] = [...segmentsOf(pts, (p) => p.val, xPos, yPos)]
  if (band) {
    lines.push(...segmentsOf(pts, (p) => p.hi, xPos, yPos))
    lines.push(...segmentsOf(pts, (p) => p.lo, xPos, yPos))
  }

  const obstacles: Rect[] = []
  const requests: LabelRequest[] = []
  const bounds: Rect = { x: pad.left, y: 2, w: W - pad.left - 2, h: plotBottom - 2 }

  // The end of the line: a dot, the caption and the value, beside it in the right gutter.
  const end = last
    ? {
        x: xPos(last.xYr),
        y: yPos(last.val),
        caption,
        value: endValue,
        label: null as PlacedLabel | null,
      }
    : null
  if (end) {
    obstacles.push({ x: end.x - DOT, y: end.y - DOT, w: DOT * 2, h: DOT * 2 })
    requests.push({
      id: 'end',
      w: endW,
      h: END_H,
      priority: 100,
      anchor: { x: end.x, y: end.y },
      candidates: [
        { x: end.x + 9, y: end.y - END_H / 2 },
        { x: end.x + 9, y: end.y - END_H - 4 },
        { x: end.x + 9, y: end.y + 4 },
        { x: end.x - endW - 9, y: end.y - END_H - 6 },
        { x: end.x - endW - 9, y: end.y + 6 },
      ],
      slide: { step: 4, max: 120 },
    })
  }

  // Each lifestyle's target line, and the point the projection reaches it.
  const targets: DrawnTarget[] = []
  const crossings: DrawnCrossing[] = []
  if (showMarkers) {
    input.lifestyles.forEach((line, i) => {
      const colour = (i % LIFESTYLE_COLOURS) + 1
      const y = yPos(line.target)
      if (!inPlot(y)) return
      const text = targetText(line, money, Math.min(pw - 8, narrow ? pw - 8 : 260))
      targets.push({ id: line.id, colour, y, label: null, text })
      lines.push({ x1: pad.left, y1: y, x2: plotRight, y2: y })
      const w = textWidth(text, 12, 500)
      const right = plotRight - w - 4
      const left = pad.left + 4
      const mid = pad.left + (pw - w) / 2
      requests.push({
        id: `target:${line.id}`,
        w,
        h: LINE_H,
        priority: 90 - i,
        candidates: [
          { x: right, y: y - LINE_H - 2 },
          { x: left, y: y - LINE_H - 2 },
          { x: mid, y: y - LINE_H - 2 },
          { x: right, y: y + 3 },
          { x: left, y: y + 3 },
          { x: mid, y: y + 3 },
        ],
        slide: { step: 4, max: 48 },
      })

      const c = line.crossing
      if (!c) return
      const cx = xPos(c.xYr)
      const cy = yPos(curveValAt(pts, c.xYr, line.target))
      if (!inPlot(cy) || cx < pad.left - 0.5 || cx > plotRight + 0.5) return
      const tagText = crossingText(line, narrow)
      crossings.push({ id: line.id, colour, cx, cy, tag: null, text: tagText })
      obstacles.push({ x: cx - DOT, y: cy - DOT, w: DOT * 2, h: DOT * 2 })
      lines.push({ x1: cx, y1: cy, x2: cx, y2: plotBottom })
      const tw = textWidth(tagText, 12, 500) + 16
      const tx = cx - tw / 2
      requests.push({
        id: `crossing:${line.id}`,
        w: tw,
        h: TAG_H,
        priority: 70 - i,
        anchor: { x: cx, y: cy },
        candidates: [
          { x: tx, y: cy - 14 - TAG_H },
          { x: tx, y: pad.top },
          { x: tx, y: pad.top + TAG_H + 4 },
          { x: tx, y: cy + 14 },
          { x: cx + 10, y: cy - TAG_H - 6 },
          { x: cx - tw - 10, y: cy - TAG_H - 6 },
        ],
        slide: { step: 6, max: 72 },
      })
    })
  }

  // The ±3% lines' ends.
  if (band && last) {
    const bx = xPos(last.xYr)
    for (const [id, v] of [
      ['hi', last.hi],
      ['lo', last.lo],
    ] as const) {
      const by = yPos(v)
      requests.push({
        id,
        w: bandW,
        h: LINE_H,
        priority: 50,
        anchor: { x: bx, y: by },
        candidates: [
          { x: bx + 8, y: by - LINE_H / 2 },
          { x: bx + 8, y: id === 'hi' ? by - LINE_H - 2 : by + 2 },
        ],
        slide: { step: 3, max: 60 },
      })
    }
  }

  const { placed, overflow } = layoutLabels(requests, {
    bounds,
    obstacles,
    lines,
    gap: 3,
    leaderAfter: 10,
  })
  const byId = new Map(placed.map((p) => [p.id, p]))

  if (end) end.label = byId.get('end') ?? null
  for (const t of targets) t.label = byId.get(`target:${t.id}`) ?? null
  for (const c of crossings) {
    const tag = byId.get(`crossing:${c.id}`) ?? null
    // The stem from the dot to its tag is drawn whenever they are apart, so always keep it.
    if (tag && !tag.leader) {
      const toTop = Math.abs(tag.y + tag.h - c.cy)
      const toBottom = Math.abs(tag.y - c.cy)
      if (Math.min(toTop, toBottom) > DOT) {
        const below = tag.y > c.cy
        tag.leader = {
          x1: c.cx,
          y1: c.cy,
          x2: Math.min(Math.max(c.cx, tag.x), tag.x + tag.w),
          y2: below ? tag.y : tag.y + tag.h,
        }
      }
    }
    c.tag = tag
  }

  const legend: LegendEntry[] = []
  for (const id of overflow) {
    if (id === 'end' && end) {
      legend.push({ id, kind: 'end', colour: null, text: `${caption} ${endValue}` })
    } else if (id === 'hi' || id === 'lo') {
      if (!legend.some((e) => e.kind === 'band')) {
        legend.push({
          id: 'band',
          kind: 'band',
          colour: null,
          text: RETIREMENT.range({ percent: formatPercent(3) }),
        })
      }
    } else if (id.startsWith('target:')) {
      const t = targets.find((x) => `target:${x.id}` === id)
      if (t) legend.push({ id, kind: 'target', colour: t.colour, text: t.text })
    } else if (id.startsWith('crossing:')) {
      const c = crossings.find((x) => `crossing:${x.id}` === id)
      const line = input.lifestyles.find((l) => `crossing:${l.id}` === id)
      if (c && line) {
        legend.push({
          id,
          kind: 'crossing',
          colour: c.colour,
          text: RETIREMENT.reached({
            lifestyle: shortLabel(line.label, 26),
            when: crossingText(line, true),
          }),
        })
      }
    }
  }

  return {
    W,
    H,
    pad,
    pw,
    ph,
    scale,
    gridVals: scale.gridVals,
    tickText,
    xTicks,
    xPos,
    yPos,
    mainPath,
    band,
    end,
    hiLabel: byId.get('hi') ?? null,
    loLabel: byId.get('lo') ?? null,
    targets,
    crossings,
    legend,
  }
}
