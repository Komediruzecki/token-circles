/**
 * Collision-free placement for a chart's direct labels.
 *
 * A chart names its lines where they are: an end value beside the last point, a target line's name
 * above the line, a milestone tag over the point it marks. Each label offers a few positions in the
 * order it would like them. The labels are placed most important first, each at the first position
 * that touches no label already placed and no fixed obstacle (a dot, an end marker). When every
 * offered position is taken, the label slides up and down from them in small steps; a label that
 * still finds no room is handed back as overflow, for the chart to list in a legend under the plot
 * instead of drawing it over another.
 *
 * So no two placed labels intersect by construction, whatever the data does: a line that ends
 * below zero, a line that ends on a target line, five targets a few thousand apart.
 *
 * Lines are softer than labels. A label may sit on a line when nothing else is free, but a position
 * clear of every line wins over an earlier one that crosses a line.
 *
 * Pure geometry in the chart's own units (the redesigned charts draw at one unit per CSS pixel),
 * so it runs in a unit test as it does in the page.
 */

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Point {
  x: number
  y: number
}

export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface LabelRequest {
  id: string
  w: number
  h: number
  /** Top-left corners the label would like, best first. */
  candidates: readonly Point[]
  /** What the label names. A short leader joins the two when the label had to move away. */
  anchor?: Point
  /** Placed before lower numbers. Equal priorities keep their order. */
  priority?: number
  /** How far the label may slide up or down from its candidates, and in what step. */
  slide?: { step: number; max: number }
}

export interface PlacedLabel extends Rect {
  id: string
  /** From the anchor to the nearest edge of the label, or null when the label sits by it. */
  leader: Segment | null
}

export interface LayoutOptions {
  /** Where labels may go. A position that leaves it is not used. */
  bounds: Rect
  /** Fixed marks no label may cover: the end marker, crossing dots. */
  obstacles?: readonly Rect[]
  /** Lines a label should keep off when it can. */
  lines?: readonly Segment[]
  /** Clear space kept between two labels, and between a label and an obstacle. */
  gap?: number
  /** A label further than this from its anchor gets a leader. */
  leaderAfter?: number
}

export interface LayoutResult {
  placed: PlacedLabel[]
  /** Ids of the labels that found no room, in the order they were tried. */
  overflow: string[]
}

export function intersects(a: Rect, b: Rect, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
  )
}

function inside(r: Rect, bounds: Rect): boolean {
  return (
    r.x >= bounds.x - 0.01 &&
    r.y >= bounds.y - 0.01 &&
    r.x + r.w <= bounds.x + bounds.w + 0.01 &&
    r.y + r.h <= bounds.y + bounds.h + 0.01
  )
}

/** Whether a segment passes through a rectangle (Liang-Barsky clipping). */
export function segmentHitsRect(s: Segment, r: Rect): boolean {
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  let t0 = 0
  let t1 = 1
  const edges: Array<[number, number]> = [
    [-dx, s.x1 - r.x],
    [dx, r.x + r.w - s.x1],
    [-dy, s.y1 - r.y],
    [dy, r.y + r.h - s.y1],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
  }
  return t0 <= t1
}

/** The point of a rectangle nearest to `p`. */
function nearestOnRect(p: Point, r: Rect): Point {
  return {
    x: Math.min(Math.max(p.x, r.x), r.x + r.w),
    y: Math.min(Math.max(p.y, r.y), r.y + r.h),
  }
}

/** Candidates first, then each candidate slid down and up by one step, two steps, and so on. */
function positions(req: LabelRequest, bounds: Rect): Point[] {
  const clampX = (x: number) => Math.min(Math.max(x, bounds.x), bounds.x + bounds.w - req.w)
  const base = req.candidates.map((c) => ({ x: clampX(c.x), y: c.y }))
  const out = [...base]
  const slide = req.slide
  if (slide && slide.step > 0) {
    for (let d = slide.step; d <= slide.max + 0.001; d += slide.step) {
      for (const c of base) {
        out.push({ x: c.x, y: c.y + d })
        out.push({ x: c.x, y: c.y - d })
      }
    }
  }
  return out
}

export function layoutLabels(
  requests: readonly LabelRequest[],
  options: LayoutOptions
): LayoutResult {
  const gap = options.gap ?? 2
  const obstacles = options.obstacles ?? []
  const lines = options.lines ?? []
  const leaderAfter = options.leaderAfter ?? 4
  const order = requests
    .map((req, i) => ({ req, i }))
    .sort((a, b) => (b.req.priority ?? 0) - (a.req.priority ?? 0) || a.i - b.i)

  const placed: PlacedLabel[] = []
  const overflow: string[] = []

  for (const { req } of order) {
    let firstFree: Rect | null = null
    let clear: Rect | null = null
    for (const p of positions(req, options.bounds)) {
      const r = { x: p.x, y: p.y, w: req.w, h: req.h }
      if (!inside(r, options.bounds)) continue
      if (placed.some((o) => intersects(r, o, gap))) continue
      if (obstacles.some((o) => intersects(r, o, gap))) continue
      firstFree ??= r
      if (!lines.some((s) => segmentHitsRect(s, r))) {
        clear = r
        break
      }
    }
    const r = clear ?? firstFree
    if (!r) {
      overflow.push(req.id)
      continue
    }
    let leader: Segment | null = null
    if (req.anchor) {
      const near = nearestOnRect(req.anchor, r)
      if (Math.hypot(near.x - req.anchor.x, near.y - req.anchor.y) > leaderAfter) {
        leader = { x1: req.anchor.x, y1: req.anchor.y, x2: near.x, y2: near.y }
      }
    }
    placed.push({ id: req.id, ...r, leader })
  }

  return { placed, overflow }
}

/**
 * The width a line of chart text takes, a little generously so a box drawn from it holds the real
 * text. Measured against IBM Plex Sans, the app's text face: digits are tabular at 0.6em, and
 * capitals, lower case and punctuation each have their own average.
 */
export function textWidth(text: string, fontPx = 12, weight: 400 | 500 | 600 = 400): number {
  let em = 0
  for (const ch of text) {
    if (/\d/.test(ch)) em += 0.6
    else if (/[A-Z]/.test(ch)) em += 0.68
    else if (/[a-z]/.test(ch)) em += 0.55
    else if (ch === ' ') em += 0.27
    else if (/[.,:;'·|]/.test(ch)) em += 0.3
    else if (ch === '%') em += 0.86
    else if (ch === '-' || ch === '−') em += 0.42
    else if (ch === '…') em += 0.9
    else em += 0.66
  }
  const bold = weight >= 600 ? 1.06 : weight >= 500 ? 1.03 : 1
  return Math.ceil(em * fontPx * bold)
}

/** Every pair of rectangles that intersect, for tests and for a check in development. */
export function overlappingPairs(
  rects: readonly (Rect & { id: string })[]
): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (intersects(rects[i]!, rects[j]!)) out.push([rects[i]!.id, rects[j]!.id])
    }
  }
  return out
}
