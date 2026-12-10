/**
 * Where a group's flyout opens and how its arc runs (brand redesign, phase one).
 *
 * The flyout opens beside the rail, centred on the group token and kept inside the window. Its
 * arc is a circle centred on the token, so the pages read as orbiting their group: each page's
 * node sits on that circle, at the height of its row, and its label starts a fixed step to the
 * right of the node. The radius is the larger of two: the nearest node a set reach from the
 * token, and the farthest row's node still at least `minNodeX` inside the flyout. The caption
 * starts where the first label starts, not past the arc's widest point (the mockup's ragged
 * caption, must-change 3 of the review).
 *
 * The arc, its nodes and the caption are drawn inside the flyout's 1 px border, so their numbers
 * are in the flyout's own pixels from the inside of that border. The reveal is a clip-path, which
 * measures from the outside of it.
 */

export const ORBIT = {
  /** Between the rail's edge and the flyout. */
  gap: 6,
  /** Above the first row: room for the caption. */
  padTop: 36,
  padBottom: 12,
  /** The least room kept between the flyout and the window's top and bottom. */
  margin: 8,
  /** How far right of the token's centre the nearest node sits, by mouse and by touch. */
  reach: 52,
  touchReach: 60,
  /** No node closer than this to the flyout's left edge. */
  minNodeX: 18,
  /** From a node's centre to its label's left edge: the 8 px node's half and a 10 px gap. */
  labelOffset: 14,
  /** The widest a flyout gets; the reveal's full circle covers it. */
  maxWidth: 400,
  /** The flyout's border. */
  border: 1,
} as const

export interface OrbitInput {
  /** The group token's centre, in window pixels. */
  readonly tokenX: number
  readonly tokenY: number
  /** The rail's right edge, in window pixels. */
  readonly railRight: number
  readonly viewportHeight: number
  /** How many pages the group holds. */
  readonly count: number
  /** One row: 40 px by mouse, 44 px by touch. */
  readonly rowHeight: number
  readonly touch: boolean
}

export interface OrbitLayout {
  /** The flyout's box, in window pixels. */
  readonly left: number
  readonly top: number
  readonly height: number
  /** The arc's circle, in the flyout's pixels inside its border: centred on the token. */
  readonly cx: number
  readonly cy: number
  readonly r: number
  /** Each page's node: on the arc, at the height of its row's centre. */
  readonly nodes: readonly { readonly x: number; readonly y: number }[]
  /** The caption's left edge: the first label's. */
  readonly captionX: number
  /** The arc, as an svg path through the flyout from top to bottom. */
  readonly path: string
  /** The reveal grows from the token to a circle that covers the whole flyout (border box). */
  readonly originX: number
  readonly originY: number
  readonly revealRadius: number
}

const round = (n: number) => Math.round(n * 100) / 100

export function layoutOrbit(input: OrbitInput): OrbitLayout {
  const { count, rowHeight } = input
  const height = ORBIT.padTop + count * rowHeight + ORBIT.padBottom + 2 * ORBIT.border
  const wanted = input.tokenY - ORBIT.padTop - (count * rowHeight) / 2
  const lowest = input.viewportHeight - ORBIT.margin - height
  const top = Math.max(ORBIT.margin, Math.min(wanted, lowest))
  const left = input.railRight + ORBIT.gap
  const cx = input.tokenX - left - ORBIT.border
  const cy = input.tokenY - top - ORBIT.border
  const rows = Array.from({ length: count }, (_, i) => ORBIT.padTop + i * rowHeight + rowHeight / 2)
  const farthest = Math.max(...rows.map((y) => Math.abs(y - cy)))
  const reach = input.touch ? ORBIT.touchReach : ORBIT.reach
  const r = Math.max(reach - cx, Math.hypot(farthest, ORBIT.minNodeX - cx))
  const xAt = (y: number) => cx + Math.sqrt(Math.max(0, r * r - (y - cy) ** 2))
  const nodes = rows.map((y) => ({ x: xAt(y), y }))
  // The arc enters at the flyout's left edge, as if from behind the rail, and leaves the same way;
  // where the circle reaches past the top or bottom edge, it runs to just inside it instead.
  const span = Math.sqrt(r * r - cx * cx)
  const y0 = Math.max(4, cy - span)
  const y1 = Math.min(height - 2 * ORBIT.border - 4, cy + span)
  const path = `M ${round(xAt(y0))} ${round(y0)} A ${round(r)} ${round(r)} 0 0 1 ${round(xAt(y1))} ${round(y1)}`
  const originX = cx + ORBIT.border
  const originY = cy + ORBIT.border
  const revealRadius = Math.ceil(
    Math.hypot(ORBIT.maxWidth - originX, Math.max(originY, height - originY))
  )
  return {
    left,
    top,
    height,
    cx,
    cy,
    r,
    nodes,
    captionX: nodes[0].x + ORBIT.labelOffset,
    path,
    originX,
    originY,
    revealRadius,
  }
}
