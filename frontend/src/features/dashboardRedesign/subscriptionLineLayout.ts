/**
 * Where the Dashboard's bills and subscriptions line puts its day nodes and their callouts, in
 * pixels along the measured axis, so that no callout covers another callout or a node.
 *
 * Charges share a node only when they fall on the same day: that node is a stack of up to three
 * overlapping brand circles, with "+N" for the rest. Nodes keep their date order and move apart
 * only as far as a readable spacing needs (LINE.minPitch between centres, more for wide stacks).
 * When the measured axis is too short for that, the line does not squeeze: it takes the width it
 * needs and the view scrolls it sideways. Each callout then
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
  /** How far each brand circle of a same-day stack sits right of the one before it. */
  stackStep: 20,
  /** Brand circles a stack shows before it counts the rest as "+N". */
  stackFaces: 3,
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
  /** Least distance between two neighbouring node centres: the readable spacing. */
  minPitch: 52,
  /** A line too long for its axis gets this much more than its tightest width, to keep gaps. */
  scrollSlack: 1.25,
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
  /** A hint that may be left off without losing anything. */
  optional?: boolean
}

export interface LineNodeInput {
  key: string
  /** The day's place on the axis from 0 (today) to 1 (30 days on). */
  at: number
  /** Width of the node: a circle, or a stack of them (stackWidth). */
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
  /** The axis length the nodes were laid out on: the measured width, or more when it scrolls. */
  width: number
  /** Whether the nodes did not fit the measured width at the readable spacing. */
  scroll: boolean
  /** Centre of each node along the axis, by key. */
  nodeX: Record<string, number>
  callouts: Record<string, PlacedCallout>
  /** Callouts with no room, left off the line. */
  hidden: string[]
  /** Space the callouts need above and below the axis line. */
  above: number
  below: number
}

/** Charges grouped by their day, in date order. Only charges on the same day share a group. */
export function groupSameDay<T extends { nextDate: string }>(
  items: T[]
): Array<{ date: string; items: T[] }> {
  const grouped = new Map<string, T[]>()
  for (const item of items) {
    const list = grouped.get(item.nextDate) ?? []
    list.push(item)
    grouped.set(item.nextDate, list)
  }
  return [...grouped.entries()]
    .sort(([date], [other]) => date.localeCompare(other))
    .map(([date, list]) => ({ date, items: list }))
}

/** How many brand circles a day of `count` charges shows, and how many "+N" counts. */
export function stackFaces(count: number): { shown: number; extra: number } {
  const shown = Math.min(LINE.stackFaces, Math.max(1, count))
  return { shown, extra: Math.max(0, count - shown) }
}

/** Width of a day's node: one circle, or overlapping circles with "+N" as a face of its own. */
export function stackWidth(count: number): number {
  const { shown, extra } = stackFaces(count)
  const faces = shown + (extra > 0 ? 1 : 0)
  return LINE.circle + (faces - 1) * LINE.stackStep
}

/** Least distance between the centres of two neighbouring nodes. */
function pitch(a: { w: number }, b: { w: number }): number {
  return Math.max(LINE.minPitch, (a.w + b.w) / 2 + LINE.nodeGap)
}

/** The shortest axis that holds these nodes, in order, at the readable spacing. */
export function lineNeeds(nodes: Array<{ w: number }>): number {
  if (nodes.length === 0) return 0
  let total = (nodes[0]!.w + nodes[nodes.length - 1]!.w) / 2
  for (let i = 1; i < nodes.length; i++) total += pitch(nodes[i - 1]!, nodes[i]!)
  return Math.ceil(total)
}

/** Spread node centres so neighbours keep the readable spacing (pitch), inside [0, width]. */
export function spreadNodes(width: number, nodes: Array<{ at: number; w: number }>): number[] {
  const xs = nodes.map((n) => Math.min(width - n.w / 2, Math.max(n.w / 2, n.at * width)))
  for (let i = 1; i < xs.length; i++) {
    const need = pitch(nodes[i - 1]!, nodes[i]!)
    if (xs[i]! - xs[i - 1]! < need) xs[i] = xs[i - 1]! + need
  }
  for (let i = xs.length - 1; i >= 0; i--) {
    const limit =
      i === xs.length - 1 ? width - nodes[i]!.w / 2 : xs[i + 1]! - pitch(nodes[i]!, nodes[i + 1]!)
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

/**
 * Lays the line out on an axis `viewWidth` wide. When the nodes need more than that, the axis grows
 * to what they need plus LINE.scrollSlack, and `scroll` tells the view to let it scroll sideways.
 */
export function layoutSubscriptionLine(viewWidth: number, nodes: LineNodeInput[]): LineLayout {
  const needs = lineNeeds(nodes)
  const scroll = needs > viewWidth
  const width = scroll ? Math.ceil(needs * LINE.scrollSlack) : viewWidth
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
  return { width, scroll, nodeX, callouts, hidden, above, below }
}
