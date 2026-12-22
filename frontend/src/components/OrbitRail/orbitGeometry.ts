/**
 * Where a group's flyout opens and how its arc runs (brand redesign, phase one).
 *
 * The flyout opens beside the rail, centred on the group token and kept inside the window. Its
 * arc is a circle centred on the token, so the pages read as orbiting their group: each page's
 * node sits on that circle, at the height of its row, and its label starts a fixed step to the
 * right of the node. The radius is the larger of two: the nearest node a set reach from the
 * token, and the farthest row's node still at least `minNodeX` inside the flyout. The caption
 * starts where the first label starts, not past the arc's widest point (the design review found the
 * mockup's caption ragged).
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
  /** The flyout's corner radius; inside the border, where the arc is clipped, it is one less. */
  radius: 22,
  /** How far past the flyout's inner edge the arc runs at each end, under the border. */
  overrun: 2,
} as const

/**
 * A token's satellites: one per page in its group, or per other profile in view on the household
 * chip. They sit on a ring just off the disc (the stylesheet's --sat-r), a fixed step apart and
 * centred on the disc's right. A long row closes up, so the fan stays within its span, clear of the
 * tokens above and below.
 */
export const SATELLITES = {
  /**
   * Degrees between neighbours along the ring: close enough that the gap to the next group's
   * satellites, one row down, is at least 1.6 times the step (1.8 between two groups of four on
   * the 76 px rail), so each group's read as a set; far enough that the dots stay 4 px clear of
   * each other.
   */
  step: 19,
  /** The widest the fan opens, in degrees. */
  span: 110,
} as const

/** Where satellite `i` of `count` sits on the ring, in degrees clockwise from the disc's right. */
export function satelliteAngle(i: number, count: number): number {
  const step = count > 1 ? Math.min(SATELLITES.step, SATELLITES.span / (count - 1)) : 0
  return (i - (count - 1) / 2) * step
}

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
  /** The arc, as an svg path through the flyout from top to bottom, past its inner edge at both ends. */
  readonly path: string
  /** The reveal grows from the token to a circle that covers the whole flyout (border box). */
  readonly originX: number
  readonly originY: number
  readonly revealRadius: number
}

const round = (n: number) => Math.round(n * 100) / 100

/**
 * The arc from above the first row to below the last. Each end runs out of the flyout, across its
 * top or bottom edge or in at its left edge as if from behind the rail, whichever it meets first,
 * and on `overrun` px past it: the svg is clipped to the flyout's inner rounded edge, so both ends
 * pass under the border the same way, corners included. Only the left corners can meet the arc, so
 * the flyout's width is taken as the widest it gets.
 */
function arcPath(cx: number, cy: number, r: number, firstRow: number, lastRow: number, h: number) {
  const w = ORBIT.maxWidth
  const corner = ORBIT.radius - ORBIT.border + ORBIT.overrun
  // How far a point on the circle lies outside the inner box grown by the overrun (negative inside).
  const outside = (t: number) => {
    const x = cx + r * Math.cos(t)
    const y = cy + r * Math.sin(t)
    const qx = Math.abs(x - w / 2) - (w / 2 + ORBIT.overrun - corner)
    const qy = Math.abs(y - h / 2) - (h / 2 + ORBIT.overrun - corner)
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner
  }
  // From a row's node, inside, toward the circle's top or bottom, which lies left of the flyout
  // (the token's centre is on the rail): halve the step until it meets the grown edge.
  const edge = (inside: number, beyond: number) => {
    let [a, b] = [inside, beyond]
    for (let i = 0; i < 40; i++) {
      const m = (a + b) / 2
      if (outside(m) < 0) a = m
      else b = m
    }
    return b
  }
  const angleOf = (y: number) => Math.asin(Math.max(-1, Math.min(1, (y - cy) / r)))
  const at = (t: number) => `${round(cx + r * Math.cos(t))} ${round(cy + r * Math.sin(t))}`
  const t0 = edge(angleOf(firstRow), -Math.PI / 2)
  const t1 = edge(angleOf(lastRow), Math.PI / 2)
  return `M ${at(t0)} A ${round(r)} ${round(r)} 0 0 1 ${at(t1)}`
}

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
  const path = arcPath(cx, cy, r, rows[0], rows[rows.length - 1], height - 2 * ORBIT.border)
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
