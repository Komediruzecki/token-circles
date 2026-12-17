/**
 * Where the Dashboard's bills and subscriptions line puts its day nodes and their callouts, in
 * pixels along the measured axis, so that no callout covers another callout or a node.
 *
 * Nodes keep their date order and move apart only as far as their widths need. Each callout then
 * takes the first free place from a short list: its own side of the line first (the zigzag the
 * line always had), then the other side, then a second row further out, and in each row slightly
 * left or right of its node, never more than 24 px off centre. A callout that finds
 * no room at full width tries again narrower, its text cut with an ellipsis; one that still finds
 * none is left off, and its node keeps the name in its accessible label and its list.
 */
import { layoutLabels, textWidth } from '../../components/charts'
import type { LabelRequest } from '../../components/charts'

/** Pixel sizes shared with SubscriptionsView.module.css. */
export const LINE = {
  /** The circle node of a single charge. */
  circle: 36,
  /** The pill node of a day with several charges. */
  pillH: 32,
  /** Space between a node's edge and its first row of callouts. */
  clear: 10,
  /** One text line of a callout (12 px at line-height 1.25). */
  lineH: 15,
  /** Distance between two rows of callouts on one side. */
  rowPitch: 36,
  /** Widest a callout grows; longer text is cut with an ellipsis. */
  maxW: 150,
  /** Narrowest a callout is cut to before it is left off. */
  minW: 76,
  /** Least space between two nodes. */
  nodeGap: 6,
  /** The stage's side padding: callouts may reach into it. */
  sidePad: 28,
} as const

export interface LineCalloutInput {
  id: string
  /** One or two lines; the first is the bold name. */
  lines: string[]
  /** The side tried first. */
  prefer: 'above' | 'below'
  priority: number
  /** A hint that may be left off without losing anything (the "Open list" cue). */
  optional?: boolean
}

export interface LineNodeInput {
  key: string
  /** The day's place on the axis from 0 (today) to 1 (30 days on). */
  at: number
  /** Width of the node: a circle, or a pill sized to its count and total. */
  w: number
  h: number
  callouts: LineCalloutInput[]
}

export interface PlacedCallout {
  id: string
  x: number
  /** Top edge, relative to the axis line (negative is above). */
  y: number
  w: number
  h: number
}

export interface LineLayout {
  /** Centre of each node along the axis, by key. */
  nodeX: Record<string, number>
  callouts: Record<string, PlacedCallout>
  /** Callouts with no room, left off the line. */
  hidden: string[]
  /** Space the callouts need above and below the axis line. */
  above: number
  below: number
}

/** Width of a pill node from its text: 12 px semibold, 12 px padding each side, 1 px border. */
export function pillWidth(text: string): number {
  return Math.ceil(textWidth(text, 12, 600)) + 26
}

/** Whether nodes of these widths fit side by side on an axis this wide, with their gaps. */
export function nodesFit(width: number, widths: number[]): boolean {
  const total =
    widths.reduce((sum, w) => sum + w, 0) + LINE.nodeGap * Math.max(0, widths.length - 1)
  return total <= width
}

/** Spread node centres so neighbours keep LINE.nodeGap between their edges, inside [0, width]. */
export function spreadNodes(width: number, nodes: Array<{ at: number; w: number }>): number[] {
  const xs = nodes.map((n) => Math.min(width - n.w / 2, Math.max(n.w / 2, n.at * width)))
  for (let i = 1; i < xs.length; i++) {
    const need = (nodes[i - 1]!.w + nodes[i]!.w) / 2 + LINE.nodeGap
    if (xs[i]! - xs[i - 1]! < need) xs[i] = xs[i - 1]! + need
  }
  for (let i = xs.length - 1; i >= 0; i--) {
    const limit =
      i === xs.length - 1
        ? width - nodes[i]!.w / 2
        : xs[i + 1]! - (nodes[i]!.w + nodes[i + 1]!.w) / 2 - LINE.nodeGap
    if (xs[i]! > limit) xs[i] = Math.max(nodes[i]!.w / 2, limit)
  }
  return xs
}

function calloutWidth(lines: string[], cap: number): number {
  const widest = Math.max(...lines.map((text, i) => textWidth(text, 12, i === 0 ? 600 : 400) + 4))
  return Math.ceil(Math.min(cap, widest))
}

function candidates(x: number, w: number, h: number, prefer: 'above' | 'below') {
  const reach = LINE.circle / 2 + LINE.clear
  const rows = [0, 1]
  const sides: Array<'above' | 'below'> =
    prefer === 'above' ? ['above', 'below'] : ['below', 'above']
  // Shifts keep the callout over its node and close to it: at most 24 px off centre, and never
  // so far that it stops spanning the node.
  const room = Math.max(0, Math.min(24, w / 2 - 10))
  const shifts = [0, -room / 2, room / 2, -room, room]
  const out: Array<{ x: number; y: number }> = []
  for (const row of rows) {
    for (const side of sides) {
      const y = side === 'above' ? -reach - h - row * LINE.rowPitch : reach + row * LINE.rowPitch
      for (const s of shifts) out.push({ x: x - w / 2 + s, y })
    }
  }
  return out
}

export function layoutSubscriptionLine(width: number, nodes: LineNodeInput[]): LineLayout {
  const xs = spreadNodes(width, nodes)
  const nodeX: Record<string, number> = {}
  const obstacles = nodes.map((n, i) => {
    nodeX[n.key] = xs[i]!
    return { x: xs[i]! - n.w / 2, y: -n.h / 2, w: n.w, h: n.h }
  })
  const bounds = {
    x: -LINE.sidePad,
    y: -400,
    w: width + LINE.sidePad * 2,
    h: 800,
  }
  const requestsAt = (cap: number, only?: Set<string>): LabelRequest[] =>
    nodes.flatMap((n, i) =>
      n.callouts
        .filter((c) => !only || only.has(c.id))
        .map((c) => {
          const w = calloutWidth(c.lines, cap)
          const h = c.lines.length * LINE.lineH
          return {
            id: c.id,
            w,
            h,
            priority: c.priority,
            candidates: candidates(xs[i]!, w, h, c.prefer),
          }
        })
    )

  const first = layoutLabels(requestsAt(LINE.maxW), { bounds, obstacles, gap: 4 })
  const placed = [...first.placed]
  const optional = new Set(
    nodes.flatMap((n) => n.callouts.filter((c) => c.optional).map((c) => c.id))
  )
  const retry = new Set(first.overflow.filter((id) => !optional.has(id)))
  const hidden = first.overflow.filter((id) => optional.has(id))
  if (retry.size > 0) {
    const second = layoutLabels(requestsAt(LINE.minW, retry), {
      bounds,
      obstacles: [...obstacles, ...placed.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }))],
      gap: 4,
    })
    placed.push(...second.placed)
    hidden.push(...second.overflow)
  }

  const callouts: Record<string, PlacedCallout> = {}
  let above = 0
  let below = 0
  for (const p of placed) {
    callouts[p.id] = { id: p.id, x: p.x, y: p.y, w: p.w, h: p.h }
    above = Math.max(above, -p.y)
    below = Math.max(below, p.y + p.h)
  }
  return { nodeX, callouts, hidden, above, below }
}
